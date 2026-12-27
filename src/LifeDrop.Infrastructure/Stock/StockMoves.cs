using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;

namespace LifeDrop.Infrastructure.Stock;

// Plan step 5.132: the one place that changes a warehouse's counted stock. It calls the SQL function stock_move (migration 0098), which updates warehouse_stock,
// the batches (stock_batches) and writes the history (stock_movements) in the caller's transaction.
// Negative quantities leave the warehouse first-expiry-first (FEFO); positive ones go into the batch given, else the batch without a number (NOBATCH).
internal static class StockMoves
{
    public const string NoBatch = "NOBATCH";
    public static readonly DateOnly NoBatchExpiry = new(9999, 12, 31);

    public static class Kind
    {
        public const string Count = "count";
        public const string Issue = "issue";
        public const string DeliveryBack = "delivery_back";
        public const string Writeoff = "writeoff";
        public const string Damage = "damage";
        public const string TransferOut = "transfer_out";
        public const string TransferIn = "transfer_in";
        public const string ReturnIn = "return_in";
    }

    // Returns the signed quantity really moved (0 when the warehouse does not count the product and create is false).
    public static async Task<decimal> MoveAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId,
        Guid warehouseId, Guid productId, decimal delta, string kind, bool create, string? refType, Guid? refId, string? batch, DateOnly? expiry, string? note,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand("""
            SELECT stock_move(@tenant, @warehouse, @product, @delta, @kind, @actor, @refType, @refId, @batch, @expiry, @create, @note)
            """, connection, transaction);
        command.Parameters.Add(new NpgsqlParameter("tenant", NpgsqlDbType.Uuid) { Value = tenantId.Value });
        command.Parameters.Add(new NpgsqlParameter("warehouse", NpgsqlDbType.Uuid) { Value = warehouseId });
        command.Parameters.Add(new NpgsqlParameter("product", NpgsqlDbType.Uuid) { Value = productId });
        command.Parameters.Add(new NpgsqlParameter("delta", NpgsqlDbType.Numeric) { Value = delta });
        command.Parameters.Add(new NpgsqlParameter("kind", NpgsqlDbType.Text) { Value = kind });
        command.Parameters.Add(new NpgsqlParameter("actor", NpgsqlDbType.Uuid) { Value = actorId.Value });
        command.Parameters.Add(new NpgsqlParameter("refType", NpgsqlDbType.Text) { Value = (object?)refType ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("refId", NpgsqlDbType.Uuid) { Value = (object?)refId ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("batch", NpgsqlDbType.Text) { Value = (object?)batch ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("expiry", NpgsqlDbType.Date) { Value = (object?)expiry?.ToDateTime(TimeOnly.MinValue) ?? DBNull.Value });
        command.Parameters.Add(new NpgsqlParameter("create", NpgsqlDbType.Boolean) { Value = create });
        command.Parameters.Add(new NpgsqlParameter("note", NpgsqlDbType.Text) { Value = (object?)note ?? DBNull.Value });
        var moved = await command.ExecuteScalarAsync(cancellationToken);
        return moved is decimal value ? value : 0m;
    }

    // Puts goods back into a warehouse as the batches they left it in: the net quantity per batch of the source document's movements (kind sourceKind,
    // reference sourceRefType/sourceRefId, from sourceWarehouseId) is filled first, earliest expiry first. Any part without such a source goes to NOBATCH.
    // Returns the quantity really moved (0 when the warehouse does not count the product and create is false).
    public static async Task<decimal> ReturnFromSourceAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, TenantId tenantId, UserId actorId,
        Guid warehouseId, Guid productId, decimal quantity, string kind, bool create, string? refType, Guid? refId,
        Guid? sourceWarehouseId, string sourceKind, string sourceRefType, Guid? sourceRefId, string? note, CancellationToken cancellationToken)
    {
        var pieces = new List<(string Batch, DateOnly Expiry, decimal Quantity)>();
        if (sourceRefId is { } source && sourceWarehouseId is { } sourceWarehouse)
        {
            await using var read = new NpgsqlCommand("""
                SELECT batch_number, expiry_date, -sum(quantity) FROM stock_movements
                WHERE tenant_id = @tenant AND warehouse_id = @warehouse AND product_id = @product AND kind = @kind AND ref_type = @refType AND ref_id = @refId
                GROUP BY batch_number, expiry_date HAVING -sum(quantity) > 0
                ORDER BY expiry_date ASC, batch_number ASC
                """, connection, transaction);
            read.Parameters.Add(new NpgsqlParameter("tenant", NpgsqlDbType.Uuid) { Value = tenantId.Value });
            read.Parameters.Add(new NpgsqlParameter("warehouse", NpgsqlDbType.Uuid) { Value = sourceWarehouse });
            read.Parameters.Add(new NpgsqlParameter("product", NpgsqlDbType.Uuid) { Value = productId });
            read.Parameters.Add(new NpgsqlParameter("kind", NpgsqlDbType.Text) { Value = sourceKind });
            read.Parameters.Add(new NpgsqlParameter("refType", NpgsqlDbType.Text) { Value = sourceRefType });
            read.Parameters.Add(new NpgsqlParameter("refId", NpgsqlDbType.Uuid) { Value = source });
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                pieces.Add((reader.GetString(0), reader.GetFieldValue<DateOnly>(1), reader.GetDecimal(2)));
            }
        }

        var remaining = quantity;
        var moved = 0m;
        foreach (var piece in pieces)
        {
            if (remaining <= 0) break;
            var take = Math.Min(remaining, piece.Quantity);
            moved += await MoveAsync(connection, transaction, tenantId, actorId, warehouseId, productId, take, kind, create, refType, refId,
                piece.Batch, piece.Expiry, note, cancellationToken);
            remaining -= take;
        }
        if (remaining > 0)
        {
            moved += await MoveAsync(connection, transaction, tenantId, actorId, warehouseId, productId, remaining, kind, create, refType, refId,
                null, null, note, cancellationToken);
        }
        return moved;
    }
}
