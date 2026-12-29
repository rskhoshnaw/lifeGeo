using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using Npgsql;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Catalog;

public sealed class PostgresProductImportStore(NpgsqlDataSource dataSource) : ErpStore(dataSource), IProductImportStore
{
    public async Task<(int Created, int Existing, IReadOnlyList<int> TakenBarcodes)> ImportAsync(TenantId tenantId, UserId actorId, IReadOnlyList<ProductToImport> rows, bool dryRun, CancellationToken cancellationToken)
    {
        int created = 0, existing = 0;
        var taken = new List<int>();
        await WriteAsync<bool>(tenantId, async (transaction, _) =>
        {
            foreach (var (number, p, d) in rows)
            {
                var codes = await ScalarAsync(Command(transaction, "SELECT CASE WHEN EXISTS (SELECT 1 FROM products WHERE tenant_id = @tenant AND code = @code) THEN 'code' WHEN EXISTS (SELECT 1 FROM products WHERE tenant_id = @tenant AND barcode = @barcode) THEN 'barcode' END",
                    tenantId, P("code", p.Code), P("barcode", d.Barcode)), cancellationToken) as string;
                if (codes == "code") { existing++; continue; }
                if (codes == "barcode") { taken.Add(number); continue; }
                var id = await ScalarAsync(Command(transaction, """
                    INSERT INTO products (id, tenant_id, code, name, name_ckb, name_ar, name_en, unit, currency, base_price, status, created_by, specialty, manufacturer, scientific_name, min_stock, tracks_expiry, barcode, pack_size)
                    VALUES (gen_random_uuid(), @tenant, @code, @name, @ckb, @ar, @en, @unit, @currency, @price, 'active', @actor, @specialty, @manufacturer, @scientific, @min, coalesce(@tracks, false), @barcode, @pack) ON CONFLICT DO NOTHING RETURNING id
                    """, tenantId, P("code", p.Code), P("name", p.Name), P("ckb", p.NameCkb), P("ar", p.NameAr), P("en", p.NameEn), P("unit", p.Unit), P("currency", p.Currency), P("price", p.BasePrice), P("actor", actorId.Value),
                    P("specialty", d.Specialty), P("manufacturer", d.Manufacturer), P("scientific", d.ScientificName), P("min", d.MinStock), P("tracks", d.TracksExpiry), P("barcode", d.Barcode), P("pack", d.PackSize)), cancellationToken);
                if (id is null) { existing++; continue; }   // made by somebody else a moment ago
                created++;
                await AuditAsync(transaction, tenantId, actorId, "product.created", id.ToString()!, cancellationToken);
            }
            if (dryRun || created == 0 || taken.Count > 0) return (LedgerResult.InvalidData, false);   // anything but Success is rolled back
            await AuditAsync(transaction, tenantId, actorId, "products.imported", created.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken);
        return taken.Count > 0 ? (0, existing, taken) : (created, existing, taken);
    }
}
