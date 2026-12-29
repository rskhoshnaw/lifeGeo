using LifeDrop.Application.Accounting;
using LifeDrop.Application.Catalog;
using LifeDrop.Application.Documents;
using LifeDrop.Application.Orders;
using LifeDrop.Application.Payments;
using LifeDrop.Application.Returns;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Catalog;
using LifeDrop.Infrastructure.Customers;
using LifeDrop.Infrastructure.Documents;
using LifeDrop.Infrastructure.Roles;
using LifeDrop.Infrastructure.Visits;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.171: templates, the QR code of a paper and sent papers.
public class DocumentPaperTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private const string Png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    private static DocumentPapers Desk(ErpShop s)
    {
        var (permissions, customers, products) = (new PostgresPermissionStore(s.App), new PostgresCustomerStore(s.App), new PostgresProductStore(s.App));
        var visibility = new PriceVisibility(new PostgresPriceVisibilityStore(s.App), permissions);
        return new(new PostgresDocumentPaperStore(s.App), permissions, new OrderService(s.Orders, products, permissions, customers, new PostgresVisitStore(s.App), TimeProvider.System, visibility), new PaymentService(s.Payments, permissions, customers),
            new ReturnService(s.Returns, products, s.Orders, permissions, customers, visibility, TimeProvider.System));
    }
    private static DocumentTemplateDto Template(string kind = "all", string? name = null, string? title = null, string? footer = null, string? logo = null, string? email = null, bool? qr = null) => new(kind, title, name, null, null, email, null, footer, logo, null, qr, null);
    private static PaperDto Paper(string number = "1 / 2026") => new("Invoice", number, "2026-12-29", null, "C1 · Shifa", null, [new("Order", "O-000001")], ["Goods", "Price"], [["<b>Syrup</b>", "5,000"]], null, [new("Total", "10,000 IQD")], null, ["Prepared"]);
    private static ShareDocumentRequest Send(Guid record, string kind = "invoice", string channel = "whatsapp", string? to = "+9647700000000", int? days = null, PaperDto? paper = null) => new(Guid.NewGuid(), kind, record, channel, to, days, paper ?? Paper());

    [Fact]
    public async Task Template_ByWhoMaySetItUpAndAKindTakesTheRestFromAll()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, desk) = (shop.A, Desk(shop));
        Assert.Equal(LedgerResult.Forbidden, await desk.SetTemplateAsync(a.Id, a.Manager, "all", Template(name: "X"), None));
        Assert.Equal(LedgerResult.Success, await desk.SetTemplateAsync(a.Id, a.Finance, "all", Template(name: " Life Trading ", footer: "Thank you", logo: Png, qr: true), None));
        Assert.Equal(LedgerResult.Success, await desk.SetTemplateAsync(a.Id, a.Finance, "invoice", Template(title: "Tax invoice", footer: "Goods are not taken back"), None));
        Assert.Equal(LedgerResult.Success, await desk.SetTemplateAsync(a.Id, a.Finance, "invoice", Template(title: "Sales invoice", footer: "Goods are not taken back"), None));
        foreach (var bad in new[] { Template(email: "nobody"), Template(logo: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), Template(logo: "data:image/png;base64,PHN2Zz48L3N2Zz48c3ZnPg=="), Template(footer: new string('x', 601)), Template(logo: "https://example.com/a.png") })
            Assert.Equal(LedgerResult.InvalidData, await desk.SetTemplateAsync(a.Id, a.Finance, "all", bad, None));
        Assert.Equal(LedgerResult.InvalidData, await desk.SetTemplateAsync(a.Id, a.Finance, "visit", Template(), None));
        var (_, read) = await desk.TemplatesAsync(a.Id, a.Manager, None);
        Assert.False(read!.MayChange);
        Assert.Equal([("all", "Life Trading"), ("invoice", null)], read.Templates.Select(t => (t.Kind, t.LegalName)));

        var order = await shop.SellAsync(shop.Goods.B, 2, 5000, onTheWay: false);
        var (result, sent) = await desk.ShareAsync(a.Id, a.Sales, Send(order), None);
        Assert.Equal(LedgerResult.Success, result);
        var opened = await desk.OpenAsync(sent!.Token, None);
        Assert.Equal(("Life Trading", "Sales invoice", "Goods are not taken back", Png, true), (opened!.Company, opened.Letterhead.Title, opened.Letterhead.Footer, opened.Letterhead.Logo, opened.Letterhead.ShowQr));
        Assert.Empty((await desk.TemplatesAsync(shop.B.Id, shop.B.Finance, None)).Templates!.Templates);
    }

    [Fact]
    public async Task QrCode_TellsWhatTheRecordIsNow()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, desk) = (shop.A, Desk(shop));
        var order = await shop.SellAsync(shop.Goods.B, 2, 5000, onTheWay: false);
        async Task<string> TokenAsync(string kind, Guid id, UserId who)
        {
            var (result, links) = await desk.ChecksAsync(a.Id, who, new DocumentCheckRequest(kind, [id, Guid.NewGuid()]), None);
            Assert.Equal(LedgerResult.Success, result);
            Assert.Equal(id, links!.Single().RecordId);   // the one that does not exist is left out
            return links!.Single().Token;
        }
        var token = await TokenAsync("invoice", order, a.Sales);
        Assert.Equal(44, token.Length);
        Assert.Equal(token, await TokenAsync("invoice", order, a.Finance));   // printed twice: the same code
        var tokens = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => TokenAsync("delivery", order, a.Sales)));
        Assert.Single(tokens.Distinct());
        var facts = await desk.CheckAsync(token, None);
        Assert.Equal(("invoice", "IQD", 10000m, "valid", ErpShop.Today), (facts!.Kind, facts.Currency, facts.Amount, facts.State, facts.Date));
        var delivery = await desk.CheckAsync(tokens[0], None);
        Assert.Equal((null, "waiting"), (delivery!.Amount, delivery.State));   // no money on the paper that goes with the goods

        var payment = await shop.PayAsync(3000, "confirmed");
        var paid = await TokenAsync("payment", payment, a.Finance);
        Assert.Equal((3000m, "valid"), ((await desk.CheckAsync(paid, None))!.Amount, (await desk.CheckAsync(paid, None))!.State));
        Assert.Equal(PaymentResult.Success, await shop.Payments.VoidAsync(a.Id, a.Finance, payment, "Wrong", true, None));
        Assert.Equal("cancelled", (await desk.CheckAsync(paid, None))!.State);
        Assert.Equal(OrderResult.Success, await shop.Orders.CancelAsync(a.Id, a.Sales, order, LifeDrop.Application.Roles.AccessScope.WholeTenant(a.Sales), true, "Wrong", None));
        Assert.Equal("cancelled", (await desk.CheckAsync(token, None))!.State);

        var journal = (Guid)(await shop.SqlAsync("SELECT id FROM journal_entries LIMIT 1"))!;
        Assert.Null((await desk.CheckAsync(await TokenAsync("journal", journal, a.Finance), None))!.Amount);
        Assert.Equal(LedgerResult.Forbidden, (await desk.ChecksAsync(a.Id, a.Sales, new DocumentCheckRequest("journal", [journal]), None)).Result);
        Assert.Equal(LedgerResult.InvalidData, (await desk.ChecksAsync(a.Id, a.Finance, new DocumentCheckRequest("statement", [shop.Customer]), None)).Result);
        foreach (var bad in new[] { "", token[..43], token[..43] + (token[43] == 'A' ? 'B' : 'A'), new string('A', 44), token[..22] + new string('*', 22) }) Assert.Null(await desk.CheckAsync(bad, None));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE document_checks SET kind = 'credit'"));
    }

    [Fact]
    public async Task SentPaper_OpensUntilItExpiresOrIsClosed()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, desk) = (shop.A, Desk(shop));
        var order = await shop.SellAsync(shop.Goods.B, 2, 5000, onTheWay: false);
        var share = Send(order);
        var (_, sent) = await desk.ShareAsync(a.Id, a.Sales, share, None);
        Assert.Equal(LedgerResult.WrongState, (await desk.ShareAsync(a.Id, a.Sales, share, None)).Result);   // the same sending twice
        var opened = await desk.OpenAsync(sent!.Token, None);
        Assert.Equal(("<b>Syrup</b>", "invoice", 10000m, "valid"), (opened!.Paper.Rows[0][0], opened.Kind, opened.Now!.Amount, opened.Now.State));
        Assert.InRange(sent.ExpiresAt, DateTimeOffset.UtcNow.AddDays(29.9), DateTimeOffset.UtcNow.AddDays(30.1));
        Assert.Null(await desk.CheckAsync(sent.Token, None));   // another kind of token
        Assert.Equal(0L, await shop.SqlAsync($"SELECT count(*) FROM document_shares WHERE position('{sent.Token[22..]}' IN document_shares::text) > 0"));   // the secret is not kept

        // Everybody sees what he sent; who sets the papers up sees all.
        var mine = (await desk.SharesAsync(a.Id, a.Sales, null, null, null, None)).Shares!.Single();
        Assert.Equal((1, "+9647700000000", "whatsapp", true), (mine.Opened, mine.SentTo, mine.Channel, mine.Mine));
        Assert.Empty((await desk.SharesAsync(a.Id, a.Manager, null, null, null, None)).Shares!);
        Assert.Single((await desk.SharesAsync(a.Id, a.Finance, order, null, null, None)).Shares!);
        Assert.Empty((await desk.SharesAsync(shop.B.Id, shop.B.Finance, null, null, null, None)).Shares!);
        Assert.Equal(LedgerResult.NotFound, await desk.RevokeAsync(a.Id, a.Manager, share.Id, None));
        Assert.Equal(LedgerResult.NotFound, await desk.RevokeAsync(shop.B.Id, shop.B.Finance, share.Id, None));
        Assert.Equal(LedgerResult.Success, await desk.RevokeAsync(a.Id, a.Sales, share.Id, None));
        Assert.Null(await desk.OpenAsync(sent.Token, None));
        Assert.Equal(1, (await desk.SharesAsync(a.Id, a.Sales, null, null, null, None)).Shares!.Single().Opened);

        // Over: the day has passed.
        var (_, late) = await desk.ShareAsync(a.Id, a.Sales, Send(order, days: 1), None);
        await shop.SqlAsync("ALTER TABLE document_shares DISABLE TRIGGER USER; UPDATE document_shares SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE revoked_at IS NULL; ALTER TABLE document_shares ENABLE TRIGGER USER");
        Assert.Null(await desk.OpenAsync(late!.Token, None));

        foreach (var bad in new[] { Send(order, days: 91), Send(order, days: 0), Send(order, channel: "fax"), Send(order, paper: Paper() with { Rows = [[null!]] }), Send(order, paper: Paper() with { Note = new string('x', 200_001) }), Send(order, kind: "all") })
            Assert.Equal(LedgerResult.InvalidData, (await desk.ShareAsync(a.Id, a.Sales, bad, None)).Result);
        Assert.Equal(LedgerResult.NotFound, (await desk.ShareAsync(a.Id, a.Sales, Send(Guid.NewGuid()), None)).Result);
        Assert.Equal(LedgerResult.Forbidden, (await desk.ShareAsync(a.Id, a.Sales, Send(Guid.NewGuid(), kind: "supplierPayment"), None)).Result);
        Assert.NotEqual(LedgerResult.Success, (await desk.ShareAsync(shop.B.Id, shop.B.Finance, Send(order), None)).Result);
        Assert.Equal(LedgerResult.Success, (await desk.ShareAsync(a.Id, a.Finance, Send(shop.Customer, kind: "statement"), None)).Result);
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE document_shares SET sent_to = 'x'"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE document_shares SET revoked_at = NULL, revoked_by = NULL WHERE revoked_at IS NOT NULL"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM document_shares"));

        await using var connection = await shop.App.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await using var command = new NpgsqlCommand($"SELECT set_config('app.current_tenant', '{shop.B.Id.Value}', true); SELECT (SELECT count(*) FROM document_shares) + (SELECT count(*) FROM document_checks) + (SELECT count(*) FROM document_templates)", connection, transaction);
        await using var reader = await command.ExecuteReaderAsync();
        await reader.NextResultAsync();
        await reader.ReadAsync();
        Assert.Equal(0L, reader.GetInt64(0));
    }
}
