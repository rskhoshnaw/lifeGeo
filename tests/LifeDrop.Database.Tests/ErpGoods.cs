using LifeDrop.Domain.Common;

namespace LifeDrop.Database.Tests;

// Two warehouses, a worker who works only in the first, the keeper of the central warehouse (the first), and three products: A tracks its expiry, B and C do not.
internal sealed record ErpGoods(Guid Main, Guid Branch, UserId Worker, UserId Central, Guid A, Guid B, Guid C)
{
    public static async Task<ErpGoods> AddAsync(MigratedSchema db, ErpCompany company, string code)
    {
        var goods = new ErpGoods(Guid.NewGuid(), Guid.NewGuid(), new UserId(Guid.NewGuid()), new UserId(Guid.NewGuid()), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var tenant = company.Id.Value;
        await db.SqlAsync(tenant, $"""
            INSERT INTO users (id, tenant_id, email) VALUES ('{goods.Worker.Value}', '{tenant}', 'worker@{code}.test'), ('{goods.Central.Value}', '{tenant}', 'central@{code}.test');
            INSERT INTO user_roles (tenant_id, user_id, role_id)
            SELECT '{tenant}', u.id, r.id FROM (VALUES ('{goods.Worker.Value}'::uuid, 'WarehouseManager'), ('{goods.Central.Value}'::uuid, 'CentralWarehouse')) u(id, role) JOIN roles r ON r.tenant_id = '{tenant}' AND r.name = u.role;
            INSERT INTO warehouses (id, tenant_id, code, name) VALUES ('{goods.Main}', '{tenant}', 'M', 'Main'), ('{goods.Branch}', '{tenant}', 'B', 'Branch');
            INSERT INTO warehouse_staff (tenant_id, warehouse_id, user_id) VALUES ('{tenant}', '{goods.Main}', '{goods.Worker.Value}'), ('{tenant}', '{goods.Main}', '{goods.Central.Value}');
            INSERT INTO products (id, tenant_id, code, name, unit, currency, base_price, tracks_expiry) VALUES ('{goods.A}', '{tenant}', 'P-A', 'Syrup', 'box', 'IQD', 10, true), ('{goods.B}', '{tenant}', 'P-B', 'Gloves', 'box', 'IQD', 10, false),
                ('{goods.C}', '{tenant}', 'P-C', 'Cotton', 'box', 'IQD', 10, false);
            """);
        return goods;
    }
}
