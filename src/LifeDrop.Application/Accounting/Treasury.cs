using LifeDrop.Application.Roles;
using LifeDrop.Application.Visits;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Accounting;

// Cash boxes, bank accounts and wallets, the account of every payment method, and money moved between them (plan step 5.150). Money is decimal here and numeric in the database.

// Balance is in the account's own currency, BaseBalance in the currency of the books.
public sealed record MoneyAccountDto(Guid Id, string Kind, string Name, string? Institution, string? AccountNumber, string Currency, Guid GlAccountId, string GlCode, bool IsActive, decimal Balance, decimal BaseBalance);
// The id is chosen by the client, so sending the same request twice makes one account.
public sealed record CreateMoneyAccountRequest(Guid Id, string? Kind, string? Name, string? Institution, string? AccountNumber, string? Currency);
public sealed record UpdateMoneyAccountRequest(string? Name, string? Institution, string? AccountNumber, bool IsActive);
public sealed record MoneyDefaultDto(string Method, string Currency, Guid AccountId);
// AccountId null: no account for this method and currency any more.
public sealed record SetMoneyDefaultRequest(string? Method, string? Currency, Guid? AccountId);
public sealed record MoneyTransferDto(Guid Id, long Seq, string Number, DateOnly Date, string FromName, string FromCurrency, decimal AmountOut, string ToName, string ToCurrency, decimal AmountIn, string? Note, Guid EntryId, string EntryNumber,
    string? CreatedBy, Guid? ReversesId, Guid? ReversedById);
// AmountIn is needed only between two currencies.
public sealed record MoneyTransferRequest(Guid Id, DateOnly Date, Guid FromAccountId, Guid ToAccountId, decimal AmountOut, decimal? AmountIn, string? Note);
public sealed record ReverseTransferRequest(Guid Id, DateOnly Date, string? Reason);

public interface ITreasuryStore
{
    Task<IReadOnlyList<MoneyAccountDto>> ListAccountsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateMoneyAccountRequest account, CancellationToken cancellationToken);
    Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateMoneyAccountRequest account, CancellationToken cancellationToken);
    Task<IReadOnlyList<MoneyDefaultDto>> ListDefaultsAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task<LedgerResult> SetDefaultAsync(TenantId tenantId, UserId actorId, SetMoneyDefaultRequest request, CancellationToken cancellationToken);
    Task<IReadOnlyList<MoneyTransferDto>> ListTransfersAsync(TenantId tenantId, long? before, int limit, CancellationToken cancellationToken);
    Task<LedgerResult> TransferAsync(TenantId tenantId, UserId actorId, MoneyTransferRequest transfer, CancellationToken cancellationToken);
    Task<LedgerResult> ReverseTransferAsync(TenantId tenantId, UserId actorId, Guid transferId, ReverseTransferRequest request, CancellationToken cancellationToken);
}

public sealed class Treasury(ITreasuryStore store, IPermissionStore permissions, TimeProvider clock)
{
    public static readonly string[] Methods = ["cash", "fastpay", "fib", "other"];
    public static readonly string[] Currencies = ["IQD", "USD"];
    private static readonly string[] Kinds = ["cash", "bank", "wallet"];

    private Task<bool> MayAsync(TenantId tenantId, UserId actorId, string[] anyOf, CancellationToken cancellationToken) => permissions.MayAsync(tenantId, actorId, anyOf, cancellationToken);
    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
    private static bool TooLong(string? text, int most) => text?.Length > most;
    // Three decimals, as the database keeps it, and small enough for its columns.
    internal static bool IsAmount(decimal value) => value > 0 && value < 1_000_000_000_000m && decimal.Round(value, 3) == value;

    public async Task<(LedgerResult Result, IReadOnlyList<MoneyAccountDto> Rows)> ListAccountsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ListAccountsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, []);

    public async Task<LedgerResult> CreateAccountAsync(TenantId tenantId, UserId actorId, CreateMoneyAccountRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null) return LedgerResult.InvalidData;
        var account = request with { Name = Clean(request.Name), Institution = Clean(request.Institution), AccountNumber = Clean(request.AccountNumber) };
        if (account.Id == Guid.Empty || !Kinds.Contains(account.Kind) || !Currencies.Contains(account.Currency) || account.Name is null || TooLong(account.Name, 100) || TooLong(account.Institution, 100) || TooLong(account.AccountNumber, 60))
            return LedgerResult.InvalidData;
        return await store.CreateAccountAsync(tenantId, actorId, account, cancellationToken);
    }

    public async Task<LedgerResult> UpdateAccountAsync(TenantId tenantId, UserId actorId, Guid accountId, UpdateMoneyAccountRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null) return LedgerResult.InvalidData;
        var account = request with { Name = Clean(request.Name), Institution = Clean(request.Institution), AccountNumber = Clean(request.AccountNumber) };
        if (account.Name is null || TooLong(account.Name, 100) || TooLong(account.Institution, 100) || TooLong(account.AccountNumber, 60)) return LedgerResult.InvalidData;
        return await store.UpdateAccountAsync(tenantId, actorId, accountId, account, cancellationToken);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<MoneyDefaultDto> Rows)> ListDefaultsAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken) ? (LedgerResult.Success, await store.ListDefaultsAsync(tenantId, cancellationToken)) : (LedgerResult.Forbidden, []);

    public async Task<LedgerResult> SetDefaultAsync(TenantId tenantId, UserId actorId, SetMoneyDefaultRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Manage, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null || !Methods.Contains(request.Method) || !Currencies.Contains(request.Currency)) return LedgerResult.InvalidData;
        return await store.SetDefaultAsync(tenantId, actorId, request, cancellationToken);
    }

    public async Task<(LedgerResult Result, IReadOnlyList<MoneyTransferDto> Rows)> ListTransfersAsync(TenantId tenantId, UserId actorId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Read, cancellationToken)) return (LedgerResult.Forbidden, []);
        if (limit is < 1 or > 200) return (LedgerResult.InvalidData, []);
        return (LedgerResult.Success, await store.ListTransfersAsync(tenantId, before, limit ?? 50, cancellationToken));
    }

    public async Task<LedgerResult> TransferAsync(TenantId tenantId, UserId actorId, MoneyTransferRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || !IsAmount(request.AmountOut) || !IsAmount(request.AmountIn ?? request.AmountOut) || TooLong(Clean(request.Note), 300))
            return LedgerResult.InvalidData;
        return await store.TransferAsync(tenantId, actorId, request with { AmountIn = request.AmountIn ?? request.AmountOut, Note = Clean(request.Note) }, cancellationToken);
    }

    public async Task<LedgerResult> ReverseTransferAsync(TenantId tenantId, UserId actorId, Guid transferId, ReverseTransferRequest? request, CancellationToken cancellationToken)
    {
        if (!await MayAsync(tenantId, actorId, FinanceAccess.Post, cancellationToken)) return LedgerResult.Forbidden;
        var reason = Clean(request?.Reason);
        if (request is null || request.Id == Guid.Empty || request.Date > IraqCalendar.Today(clock) || reason is null || TooLong(reason, 300)) return LedgerResult.InvalidData;
        return await store.ReverseTransferAsync(tenantId, actorId, transferId, request with { Reason = reason }, cancellationToken);
    }
}
