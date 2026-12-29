using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using Npgsql;
using NpgsqlTypes;
using static LifeDrop.Infrastructure.Accounting.AccountingSql;

namespace LifeDrop.Infrastructure.Accounting;

// What the stores of the ERP documents share: one transaction of one tenant with its company, and the refusals of the database (LD101 ...) as results.
public abstract class ErpStore(NpgsqlDataSource dataSource)
{
    protected NpgsqlDataSource Source => dataSource;
    private static LedgerResult? Refusal(PostgresException error) => error switch
    {
        { SqlState: "LD101" } => LedgerResult.PeriodNotOpen,
        { SqlState: "LD102" } => LedgerResult.NotBalanced,
        { SqlState: "LD103" } => LedgerResult.AccountNotAllowed,
        { SqlState: "LD104" } => LedgerResult.NoExchangeRate,
        { SqlState: "LD105" or "LD107" } => LedgerResult.InvalidData,
        { SqlState: "LD108" } => LedgerResult.AlreadyReversed,
        { SqlState: "LD109" } => LedgerResult.InUse,
        { SqlState: "LD110" } => LedgerResult.WrongState,
        { SqlState: "LD111" } => LedgerResult.VersionConflict,
        { SqlState: "LD112" } => LedgerResult.MoreThanOrdered,
        { SqlState: "LD113" } => LedgerResult.BatchRequired,
        { SqlState: "LD114" } => LedgerResult.StockGone,
        { SqlState: "LD115" } => LedgerResult.DuplicateCode,
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "gl_accounts_code_key" or "money_accounts_name_key" or "suppliers_name_key" } => LedgerResult.DuplicateCode,
        { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "journal_entries_reverses_key" } => LedgerResult.AlreadyReversed,
        _ => null
    };

    // One write in one transaction; a refusal of the database (also the one at the commit) undoes all of it.
    protected async Task<(LedgerResult Result, T? Value)> WriteAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<(LedgerResult Result, T? Value)>> work, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        try
        {
            var done = await work(transaction, company);
            if (done.Result == LedgerResult.Success) await transaction.CommitAsync(cancellationToken);
            return done;
        }
        catch (PostgresException error) when (Refusal(error) is not null)
        {
            return (Refusal(error)!.Value, default);
        }
    }

    // One function of the database that makes or changes a document, with its audit line. It answers null when there is no such document.
    protected async Task<LedgerResult> DoAsync(TenantId tenantId, UserId actorId, string action, Guid target, string sql, CancellationToken cancellationToken, params (string, NpgsqlDbType, object?)[] values) =>
        (await WriteAsync<bool>(tenantId, async (transaction, company) =>
        {
            var command = Command(transaction, sql, tenantId, [P("company", company), P("actor", actorId.Value), .. values]);
            if (await ScalarAsync(command, cancellationToken) is null) return (LedgerResult.NotFound, false);
            await AuditAsync(transaction, tenantId, actorId, action, target.ToString(), cancellationToken);
            return (LedgerResult.Success, true);
        }, cancellationToken)).Result;

    protected async Task<T> ReadAsync<T>(TenantId tenantId, Func<NpgsqlTransaction, Guid, Task<T>> work, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (transaction, company) = await BeginAsync(connection, tenantId, cancellationToken);
        await using var _ = transaction;
        var value = await work(transaction, company);
        await transaction.CommitAsync(cancellationToken);   // the company and its chart may have been made just now
        return value;
    }

    protected static async Task<List<T>> RowsAsync<T>(NpgsqlCommand command, Func<NpgsqlDataReader, T> read, CancellationToken cancellationToken)
    {
        await using (command)
        {
            var rows = new List<T>();
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken)) rows.Add(read(reader));
            return rows;
        }
    }

    protected static decimal? Number(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetDecimal(column);
    protected static DateOnly? Day(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetFieldValue<DateOnly>(column);
    protected static Guid? Id(NpgsqlDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetGuid(column);

    // One value of one row, or null when there is no row.
    protected static async Task<object?> ScalarAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using (command) return await command.ExecuteScalarAsync(cancellationToken) is { } value and not DBNull ? value : null;
    }

    protected static (string, NpgsqlDbType, object?) P(string name, Guid? value) => (name, NpgsqlDbType.Uuid, value);
    protected static (string, NpgsqlDbType, object?) P(string name, string? value) => (name, NpgsqlDbType.Text, value);
    protected static (string, NpgsqlDbType, object?) P(string name, decimal? value) => (name, NpgsqlDbType.Numeric, value);
    protected static (string, NpgsqlDbType, object?) P(string name, DateOnly? value) => (name, NpgsqlDbType.Date, value);
    protected static (string, NpgsqlDbType, object?) P(string name, long? value) => (name, NpgsqlDbType.Bigint, value);
    protected static (string, NpgsqlDbType, object?) P(string name, bool? value) => (name, NpgsqlDbType.Boolean, value);
}
