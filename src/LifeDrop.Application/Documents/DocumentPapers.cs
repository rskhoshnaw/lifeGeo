using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text.Json;
using LifeDrop.Application.Accounting;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Payments;
using LifeDrop.Application.Returns;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;

namespace LifeDrop.Application.Documents;

// How the papers of a company look, the QR code on them and sending them (plan step 5.171, migration 0124).

// Kind "all": every paper. A value that is empty for one kind takes the one of "all". Logo: a small picture as a data address.
public sealed record DocumentTemplateDto(string Kind, string? Title, string? LegalName, string? Address, string? Phone, string? Email, string? TaxNumber, string? Footer, string? Logo, bool? ShowLogo, bool? ShowQr, bool? ShowSignatures);
public sealed record DocumentTemplatesDto(IReadOnlyList<DocumentTemplateDto> Templates, bool MayChange);
public sealed record DocumentCheckRequest(string? Kind, IReadOnlyList<Guid>? RecordIds);
public sealed record DocumentCheckLinkDto(Guid RecordId, string Token);
// What a QR code tells to whoever scans it: nothing about the customer or the goods.
public sealed record DocumentFactsDto(string Company, string Kind, string Number, DateOnly Date, string? Currency, decimal? Amount, string State);
// The paper as plain text for the page that shows it; nothing in it is ever read as HTML.
public sealed record PaperPair(string Label, string Value);
public sealed record PaperDto(string Title, string Number, string Date, string? Warning, string Party, string? PartyLabel, IReadOnlyList<PaperPair> Refs, IReadOnlyList<string> Columns, IReadOnlyList<IReadOnlyList<string>> Rows, IReadOnlyList<int>? Strong,
    IReadOnlyList<PaperPair> Totals, string? Note, IReadOnlyList<string> Signatures);
public sealed record ShareDocumentRequest(Guid Id, string? Kind, Guid RecordId, string? Channel, string? SentTo, int? Days, PaperDto? Paper);
public sealed record SharedDocumentDto(string Token, DateTimeOffset ExpiresAt);
public sealed record DocumentShareDto(Guid Id, long Seq, string Kind, string Title, string Number, string Channel, string? SentTo, string? SentBy, DateTimeOffset SentAt, DateTimeOffset ExpiresAt, int Opened, DateTimeOffset? LastOpenedAt, DateTimeOffset? RevokedAt, bool Mine);
// A sent paper with the head of the company and what the record is now.
public sealed record OpenedPaperDto(string Company, string Kind, PaperDto Paper, DocumentTemplateDto Letterhead, DateTimeOffset SentAt, DocumentFactsDto? Now);

public interface IDocumentPaperStore
{
    Task<IReadOnlyList<DocumentTemplateDto>> TemplatesAsync(TenantId tenantId, CancellationToken cancellationToken);
    Task SetTemplateAsync(TenantId tenantId, UserId actorId, DocumentTemplateDto template, CancellationToken cancellationToken);
    // The secret of each record; one that has a secret already keeps it. Records that do not exist are left out.
    Task<IReadOnlyDictionary<Guid, string>> ChecksAsync(TenantId tenantId, UserId actorId, string kind, IReadOnlyDictionary<Guid, string> secrets, CancellationToken cancellationToken);
    Task<DocumentFactsDto?> CheckAsync(TenantId tenantId, string secret, CancellationToken cancellationToken);
    // Null: this id was used before.
    Task<DateTimeOffset?> ShareAsync(TenantId tenantId, UserId actorId, ShareDocumentRequest share, byte[] secretHash, CancellationToken cancellationToken);
    Task<OpenedPaperDto?> OpenAsync(TenantId tenantId, byte[] secretHash, CancellationToken cancellationToken);
    Task<IReadOnlyList<DocumentShareDto>> SharesAsync(TenantId tenantId, UserId actorId, bool all, Guid? recordId, long? before, int limit, CancellationToken cancellationToken);
    Task<bool> RevokeAsync(TenantId tenantId, UserId actorId, bool any, Guid shareId, CancellationToken cancellationToken);
}

public sealed class DocumentPapers(IDocumentPaperStore store, IPermissionStore permissions, OrderService orders, PaymentService payments, ReturnService returns)
{
    public const string All = "all";
    public static readonly string[] Kinds = ["invoice", "delivery", "payment", "statement", "credit", "order", "receipt", "supplierPayment", "supplierStatement", "debit", "journal"];
    private static readonly string[] Statements = ["statement", "supplierStatement"];
    private static readonly string[] Channels = ["whatsapp", "email", "link"];
    private static readonly string[] Purchasing = [PermissionKeys.PurchasingRead, PermissionKeys.PurchasingManage, PermissionKeys.PurchasingReceive, PermissionKeys.PurchasingBills, PermissionKeys.FinanceApprove];
    private static readonly string[] Prices = [PermissionKeys.CostsRead, PermissionKeys.PurchasingBills, PermissionKeys.FinanceApprove];
    private const int MaxPaper = 200_000;

    public async Task<(LedgerResult Result, DocumentTemplatesDto? Templates)> TemplatesAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        tenantId.IsEmpty || actorId.IsEmpty ? (LedgerResult.Forbidden, null) : (LedgerResult.Success, new DocumentTemplatesDto(await store.TemplatesAsync(tenantId, cancellationToken), await MayChangeAsync(tenantId, actorId, cancellationToken)));

    public async Task<LedgerResult> SetTemplateAsync(TenantId tenantId, UserId actorId, string kind, DocumentTemplateDto? template, CancellationToken cancellationToken)
    {
        if (!await MayChangeAsync(tenantId, actorId, cancellationToken)) return LedgerResult.Forbidden;
        if (template is null || (kind != All && !Kinds.Contains(kind))) return LedgerResult.InvalidData;
        var clean = new DocumentTemplateDto(kind, kind == All ? null : Clean(template.Title), Clean(template.LegalName), Clean(template.Address), Clean(template.Phone), Clean(template.Email), Clean(template.TaxNumber), Clean(template.Footer), Clean(template.Logo),
            template.ShowLogo, template.ShowQr, template.ShowSignatures);
        if (clean.Title?.Length > 80 || clean.LegalName?.Length > 160 || clean.Address?.Length > 300 || clean.Phone?.Length > 60 || clean.TaxNumber?.Length > 60 || clean.Footer?.Length > 600
            || (clean.Email is { } email && (email.Length is < 3 or > 160 || !email.Contains('@') || email.Any(char.IsWhiteSpace))) || (clean.Logo is { } logo && !IsPicture(logo))) return LedgerResult.InvalidData;
        await store.SetTemplateAsync(tenantId, actorId, clean, cancellationToken);
        return LedgerResult.Success;
    }

    // The tokens for the QR codes of some records. A record this person may not see is left out, like one that does not exist.
    public async Task<(LedgerResult Result, IReadOnlyList<DocumentCheckLinkDto>? Links)> ChecksAsync(TenantId tenantId, UserId actorId, DocumentCheckRequest? request, CancellationToken cancellationToken)
    {
        var ids = request?.RecordIds?.Distinct().ToArray();
        if (request?.Kind is not { } kind || !Kinds.Contains(kind) || Statements.Contains(kind) || ids is not { Length: > 0 and <= 100 }) return (LedgerResult.InvalidData, null);
        var seen = new List<Guid>();
        foreach (var id in ids)
        {
            var may = await MaySeeAsync(tenantId, actorId, kind, id, cancellationToken);
            if (may is LedgerResult.Forbidden) return (may, null);
            if (may is LedgerResult.Success) seen.Add(id);
        }
        var made = await store.ChecksAsync(tenantId, actorId, kind, seen.ToDictionary(id => id, _ => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(16))), cancellationToken);
        return (LedgerResult.Success, made.Select(x => new DocumentCheckLinkDto(x.Key, Token(tenantId, x.Value))).ToList());
    }

    // Open to everybody who has the token.
    public async Task<DocumentFactsDto?> CheckAsync(string token, CancellationToken cancellationToken) => Read(token) is { } read ? await store.CheckAsync(read.Tenant, read.Secret, cancellationToken) : null;
    public async Task<OpenedPaperDto?> OpenAsync(string token, CancellationToken cancellationToken) => Read(token) is { } read ? await store.OpenAsync(read.Tenant, Hash(read.Secret), cancellationToken) : null;

    public async Task<(LedgerResult Result, SharedDocumentDto? Shared)> ShareAsync(TenantId tenantId, UserId actorId, ShareDocumentRequest? request, CancellationToken cancellationToken)
    {
        if (request is null || request.Id == Guid.Empty || request.RecordId == Guid.Empty || !Kinds.Contains(request.Kind) || !Channels.Contains(request.Channel) || request.Days is < 1 or > 90 || Clean(request.SentTo) is { Length: > 160 } || !IsPaper(request.Paper)) return (LedgerResult.InvalidData, null);
        if (await MaySeeAsync(tenantId, actorId, request.Kind!, request.RecordId, cancellationToken) is not LedgerResult.Success and var refused) return (refused, null);
        var secret = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(16));
        return await store.ShareAsync(tenantId, actorId, request with { SentTo = Clean(request.SentTo), Days = request.Days ?? 30 }, Hash(secret), cancellationToken) is { } expires
            ? (LedgerResult.Success, new SharedDocumentDto(Token(tenantId, secret), expires)) : (LedgerResult.WrongState, null);
    }

    // Whoever sets the papers up sees everything that was sent; everybody else what they sent themselves.
    public async Task<(LedgerResult Result, IReadOnlyList<DocumentShareDto>? Shares)> SharesAsync(TenantId tenantId, UserId actorId, Guid? recordId, long? before, int? limit, CancellationToken cancellationToken)
    {
        if (tenantId.IsEmpty || actorId.IsEmpty) return (LedgerResult.Forbidden, null);
        if (limit is < 1 or > 200) return (LedgerResult.InvalidData, null);
        return (LedgerResult.Success, await store.SharesAsync(tenantId, actorId, await MayChangeAsync(tenantId, actorId, cancellationToken), recordId, before, limit ?? 50, cancellationToken));
    }
    public async Task<LedgerResult> RevokeAsync(TenantId tenantId, UserId actorId, Guid shareId, CancellationToken cancellationToken) =>
        await store.RevokeAsync(tenantId, actorId, await MayChangeAsync(tenantId, actorId, cancellationToken), shareId, cancellationToken) ? LedgerResult.Success : LedgerResult.NotFound;

    private Task<bool> MayChangeAsync(TenantId tenantId, UserId actorId, CancellationToken cancellationToken) =>
        permissions.MayAsync(tenantId, actorId, [PermissionKeys.UserManageRoles, PermissionKeys.SystemAdmin, PermissionKeys.FinanceManage], cancellationToken);

    // A sales paper follows the rules of its record: the same area, and an invoice only for who sees its prices.
    private async Task<LedgerResult> MaySeeAsync(TenantId tenantId, UserId actorId, string kind, Guid id, CancellationToken cancellationToken)
    {
        switch (kind)
        {
            case "invoice" or "delivery":
                var (orderResult, order) = await orders.GetAsync(tenantId, actorId, id, cancellationToken);
                return orderResult == OrderResult.Forbidden ? LedgerResult.Forbidden : order is null || (kind == "invoice" && order.PricesHidden) ? LedgerResult.NotFound : LedgerResult.Success;
            case "payment":
                var (paymentResult, payment) = await payments.GetAsync(tenantId, actorId, id, cancellationToken);
                return paymentResult == PaymentResult.Forbidden ? LedgerResult.Forbidden : payment is null ? LedgerResult.NotFound : LedgerResult.Success;
            case "credit":
                var (returnResult, back) = await returns.GetAsync(tenantId, actorId, id, cancellationToken);
                return returnResult == ReturnResult.Forbidden ? LedgerResult.Forbidden : back is null || back.PricesHidden ? LedgerResult.NotFound : LedgerResult.Success;
            case "statement":
                var (statementResult, statement) = await payments.StatementAsync(tenantId, actorId, id, null, null, cancellationToken);
                return statementResult == PaymentResult.Forbidden ? LedgerResult.Forbidden : statement is null ? LedgerResult.NotFound : LedgerResult.Success;
            default:
                return await permissions.MayAsync(tenantId, actorId, kind switch { "journal" => FinanceAccess.Read, "order" or "receipt" => Purchasing, _ => Prices }, cancellationToken) ? LedgerResult.Success : LedgerResult.Forbidden;
        }
    }

    private static string Token(TenantId tenantId, string secret) => Base64Url.EncodeToString(tenantId.Value.ToByteArray()) + secret;
    private static (TenantId Tenant, string Secret)? Read(string token)
    {
        if (token.Length != 44 || token.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_'))) return null;
        Span<byte> tenant = stackalloc byte[16];
        return Base64Url.DecodeFromChars(token.AsSpan(0, 22), tenant, out _, out var written) == System.Buffers.OperationStatus.Done && written == 16 && new Guid(tenant) is var id && id != Guid.Empty ? (new TenantId(id), token[22..]) : null;
    }
    private static byte[] Hash(string secret) => SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(secret));

    // A real picture of a kind every browser draws and that can hold no script (so no SVG).
    private static bool IsPicture(string address)
    {
        var comma = address.IndexOf(',');
        var head = comma < 0 ? "" : address[..comma];
        if (address.Length > 280_000 || head is not ("data:image/png;base64" or "data:image/jpeg;base64" or "data:image/webp;base64")) return false;
        var bytes = new byte[address.Length];
        if (!Convert.TryFromBase64String(address[(comma + 1)..], bytes, out var length) || length < 12) return false;
        return head switch
        {
            "data:image/png;base64" => bytes.AsSpan(0, 4).SequenceEqual<byte>([0x89, 0x50, 0x4E, 0x47]),
            "data:image/jpeg;base64" => bytes.AsSpan(0, 3).SequenceEqual<byte>([0xFF, 0xD8, 0xFF]),
            _ => bytes.AsSpan(0, 4).SequenceEqual("RIFF"u8) && bytes.AsSpan(8, 4).SequenceEqual("WEBP"u8)
        };
    }

    private static bool IsPaper(PaperDto? paper) => paper is { Title.Length: > 0 and <= 160, Number.Length: <= 80, Date: not null, Party: not null, Refs.Count: <= 30, Columns.Count: <= 20, Rows.Count: <= 2000, Totals.Count: <= 20, Signatures.Count: <= 6 }
        && paper.Rows.All(r => r is { Count: <= 20 } && r.All(cell => cell is not null)) && paper.Refs.Concat(paper.Totals).All(p => p is { Label: not null, Value: not null }) && paper.Columns.Concat(paper.Signatures).All(x => x is not null)
        && JsonSerializer.SerializeToUtf8Bytes(paper).Length <= MaxPaper;

    private static string? Clean(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}
