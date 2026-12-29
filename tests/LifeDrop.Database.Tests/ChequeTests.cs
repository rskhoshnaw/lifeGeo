using LifeDrop.Application.Accounting;
using LifeDrop.Application.Payments;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.162: a cheque is money only when it is cleared, and goes with its payment after that.
public class ChequeTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static Cheques Drawer(ErpShop s) => new(new PostgresChequeStore(s.App), new PostgresPermissionStore(s.App));
    private static Approvals Queue(ErpShop s) => new(new PostgresApprovalStore(s.App), new PostgresPermissionStore(s.App));
    private static async Task<Guid> BoxAsync(ErpShop s, string name) => (await s.Money.ListAccountsAsync(s.A.Id, s.A.Finance, None)).Rows.Single(x => x.Name == name).Id;
    private static async Task<decimal> OwesAsync(ErpShop s, string currency = "IQD") => (decimal)(await s.SqlAsync($"SELECT coalesce(sum(amount), 0) FROM customer_ledger WHERE customer_id = '{s.Customer}' AND currency = '{currency}'"))!;
    private static async Task<ChequeDto> OneAsync(ErpShop s, Guid id) => (await Drawer(s).GetAsync(s.A.Id, s.A.Finance, id, None)).Cheque!.Cheque;
    private static NewChequeRequest Paper(ErpShop s, string direction = "received", decimal amount = 5000, string number = "A-1", string currency = "IQD", int days = 30) =>
        new(Guid.NewGuid(), direction, direction == "received" ? s.Customer : s.Supplier, " Rafidain ", number, currency, amount, ErpShop.Today.AddDays(days), null);
    private static async Task<Guid> AddAsync(ErpShop s, NewChequeRequest cheque)
    {
        Assert.Equal(LedgerResult.Success, await Drawer(s).AddAsync(s.A.Id, s.A.Finance, cheque, None));
        return cheque.Id;
    }
    private static Task<LedgerResult> StepAsync(ErpShop s, Guid cheque, string status, Guid? account = null, string? note = null, Guid? id = null, UserId? who = null) =>
        Drawer(s).MoveAsync(s.A.Id, who ?? s.A.Finance, cheque, new ChequeStepRequest(id ?? Guid.NewGuid(), status, account, note), None);

    [Fact]
    public async Task Received_ChangesTheAccountOnlyWhenItIsClearedAndOnce()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (dollars, box) = (await BoxAsync(shop, "Dollars"), await BoxAsync(shop, "Box"));
        var bank = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await shop.Money.CreateAccountAsync(shop.A.Id, shop.A.Finance, new CreateMoneyAccountRequest(bank, "bank", "TBI", null, null, "IQD"), None));
        await shop.BuyAsync("IQD", (shop.Goods.B, 10, 0, 1000));
        await shop.SellAsync(shop.Goods.B, 2, 5000, onTheWay: false);
        var paper = Paper(shop);
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Drawer(shop).AddAsync(shop.A.Id, shop.A.Finance, paper, None))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(LedgerResult.DuplicateCode, await Drawer(shop).AddAsync(shop.A.Id, shop.A.Finance, Paper(shop, number: "a-1"), None));   // the same paper again
        var cheque = await OneAsync(shop, paper.Id);
        Assert.Equal(("in_hand", "Rafidain", false, $"CH-{ErpShop.Today.Year}-00001", "deposited,cleared,returned"), (cheque.Status, cheque.Bank, cheque.Overdue, cheque.Number, string.Join(',', cheque.Next)));
        Assert.Equal(LedgerResult.InvalidData, await StepAsync(shop, paper.Id, "deposited"));                 // no account
        Assert.Equal(LedgerResult.AccountNotAllowed, await StepAsync(shop, paper.Id, "deposited", dollars));   // another currency
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, paper.Id, "deposited", bank));
        Assert.Equal(10000m, await OwesAsync(shop));

        var step = Guid.NewGuid();
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => StepAsync(shop, paper.Id, "cleared", bank, id: step))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, paper.Id, "cleared", bank));
        Assert.Equal((5000m, 5000m, 0m, 1L), (await OwesAsync(shop), await shop.CashAsync("TBI"), await shop.CashAsync("Box"), await shop.SqlAsync("SELECT count(*) FROM payments")));
        // Also past the program: money that came in is only taken back by its payment.
        Assert.Equal("LD110", (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => shop.SqlAsync($"SELECT move_cheque(tenant_id, company_id, gen_random_uuid(), id, 'bounced', NULL, NULL, NULL, '{shop.A.Finance.Value}') FROM cheques WHERE id = '{paper.Id}'"))).SqlState);
        cheque = await OneAsync(shop, paper.Id);
        Assert.Equal(("cleared", "TBI", true, 0), (cheque.Status, cheque.AccountName, cheque.PaymentNumber!.StartsWith("P-"), cheque.Next.Count));
        await shop.ReconcileAsync();

        // The bank takes it back: the payment is voided on its own page, and the cheque follows.
        var payment = (Guid)(await shop.SqlAsync("SELECT id FROM payments"))!;
        Assert.Equal(PaymentResult.Success, await shop.Payments.VoidAsync(shop.A.Id, shop.A.Finance, payment, "No money in the account", true, None));
        Assert.Equal((10000m, 0m, "bounced"), (await OwesAsync(shop), await shop.CashAsync("TBI"), (await OneAsync(shop, paper.Id)).Status));
        Assert.Equal(["in_hand", "deposited", "cleared", "bounced"], (await Drawer(shop).GetAsync(shop.A.Id, shop.A.Finance, paper.Id, None)).Cheque!.Events.Select(e => e.Action));
        Assert.Equal("No money in the account", (await Drawer(shop).GetAsync(shop.A.Id, shop.A.Finance, paper.Id, None)).Cheque!.Events[^1].Note);
        // Brought again, into the cash box.
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, paper.Id, "cleared", box));
        Assert.Equal((5000m, 5000m), (await OwesAsync(shop), await shop.CashAsync("Box")));
        await shop.ReconcileAsync();

        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE cheques SET amount = 1"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE cheques SET status = 'bounced'"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM cheque_events"));
    }

    [Fact]
    public async Task Received_ACorrectedPaymentStaysWithItsChequeAndAReturnedOneIsFinished()
    {
        await using var shop = await ErpShop.OpenAsync();
        var bank = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await shop.Money.CreateAccountAsync(shop.A.Id, shop.A.Finance, new CreateMoneyAccountRequest(bank, "bank", "TBI", null, null, "IQD"), None));
        var first = await AddAsync(shop, Paper(shop));
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, first, "cleared", bank));
        var old = (Guid)(await shop.SqlAsync("SELECT id FROM payments"))!;
        var (result, made) = await shop.Payments.CorrectAsync(shop.A.Id, shop.A.Finance, old, new NewPayment(shop.Customer, null, "other", "IQD", 5000, "Right number", null, Guid.NewGuid()), "Wrong number", None);
        Assert.Equal(PaymentResult.Success, result);
        Assert.Equal(("cleared", made!.Id), ((await OneAsync(shop, first)).Status, await shop.SqlAsync($"SELECT payment_id FROM cheques WHERE id = '{first}'")));
        Assert.Equal((5000m, -5000m), (await shop.CashAsync("TBI"), await OwesAsync(shop)));
        await shop.ReconcileAsync();

        var second = await AddAsync(shop, Paper(shop, number: "A-2", days: -3));
        Assert.True((await OneAsync(shop, second)).Overdue);
        Assert.Equal(LedgerResult.InvalidData, await StepAsync(shop, second, "returned"));   // why?
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, second, "bounced", note: "x"));   // it was not brought to the bank
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, second, "cancelled", note: "x"));   // only for our own
        var sums = (await Drawer(shop).SumsAsync(shop.A.Id, shop.A.Finance, None)).Sums!;
        Assert.Equal(("received", "IQD", 1, 5000m, 1, 5000m), (sums.Single().Direction, sums.Single().Currency, sums.Single().Open, sums.Single().OpenAmount, sums.Single().Overdue, sums.Single().OverdueAmount));
        Assert.Equal([second], (await Drawer(shop).ListAsync(shop.A.Id, shop.A.Finance, null, "overdue", null, null, null, None)).Rows!.Select(x => x.Id));
        Assert.Equal([first], (await Drawer(shop).ListAsync(shop.A.Id, shop.A.Finance, "received", null, "a-1", null, null, None)).Rows!.Select(x => x.Id));
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, second, "returned", note: "Paid in cash"));
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, second, "cleared", bank));
        await AddAsync(shop, Paper(shop, number: "A-2"));   // written again
        Assert.Equal((5000m, -5000m), (await shop.CashAsync("TBI"), await OwesAsync(shop)));
    }

    [Fact]
    public async Task Given_PaysTheSupplierWithTheApprovalThatAPaymentNeeds()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, box) = (shop.A, await BoxAsync(shop, "Box"));
        Task<object?> Owed() => shop.SqlAsync("SELECT coalesce(sum(amount), 0) FROM supplier_ledger");
        var first = await AddAsync(shop, Paper(shop, "given", 3000));
        Assert.Equal(("issued", "cleared,bounced,cancelled"), ((await OneAsync(shop, first)).Status, string.Join(',', (await OneAsync(shop, first)).Next)));
        Assert.Equal(0m, await Owed());
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, first, "deposited", box));
        var step = Guid.NewGuid();
        Assert.All(await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => StepAsync(shop, first, "cleared", box, id: step))), r => Assert.Equal(LedgerResult.Success, r));
        Assert.Equal((-3000m, -3000m, "cleared"), (await Owed(), await shop.CashAsync("Box"), (await OneAsync(shop, first)).Status));
        await shop.ReconcileAsync();
        // Taken back on the page of the supplier.
        Assert.Equal(LedgerResult.Success, await shop.Owing.ReversePaymentAsync(a.Id, a.Finance, step, shop.Back(), None));
        Assert.Equal((0m, 0m, "bounced"), (await Owed(), await shop.CashAsync("Box"), (await OneAsync(shop, first)).Status));
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, first, "cancelled", note: "New one written"));

        // Two people have to approve money for suppliers: the cheque waits with its payment.
        await shop.SqlAsync($"INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT '{a.Id.Value}', '{a.Manager.Value}', id FROM roles WHERE tenant_id = '{a.Id.Value}' AND name = 'FinanceManager'");
        Assert.Equal(LedgerResult.Success, await Queue(shop).SetRuleAsync(a.Id, a.Finance, "supplier_payment", new ApprovalRuleRequest(true, null), None));
        var second = await AddAsync(shop, Paper(shop, "given", 4000, "A-2"));
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, second, "cleared", box));
        var waiting = await OneAsync(shop, second);
        Assert.Equal(("issued", true, 0), (waiting.Status, waiting.WaitsForApproval, waiting.Next.Count));
        Assert.Equal((0m, 0m), (await Owed(), await shop.CashAsync("Box")));
        Assert.Equal(LedgerResult.WrongState, await StepAsync(shop, second, "cancelled", note: "x"));   // first the waiting payment
        async Task<Guid> RequestAsync() => (Guid)(await shop.SqlAsync("SELECT id FROM approval_requests WHERE status = 'submitted'"))!;
        Assert.Equal(LedgerResult.Success, await Queue(shop).DecideAsync(a.Id, a.Manager, await RequestAsync(), new ApprovalDecisionRequest("rejected", "Not yet"), None));
        Assert.Equal(("issued", false), ((await OneAsync(shop, second)).Status, (await OneAsync(shop, second)).WaitsForApproval));
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, second, "cleared", box));
        Assert.Equal(LedgerResult.Success, await Queue(shop).DecideAsync(a.Id, a.Manager, await RequestAsync(), new ApprovalDecisionRequest("approved", null), None));
        Assert.Equal((-4000m, -4000m, "cleared"), (await Owed(), await shop.CashAsync("Box"), (await OneAsync(shop, second)).Status));
        Assert.Equal(["issued", "clearing_asked", "clearing_refused", "clearing_asked", "cleared"], (await Drawer(shop).GetAsync(a.Id, a.Finance, second, None)).Cheque!.Events.Select(e => e.Action));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task Cheques_OnlyForWhoWritesInTheBooksAndNotForTheOtherCompany()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);   // works before the accounting is started
        var (a, box) = (shop.A, await BoxAsync(shop, "Box"));
        var id = await AddAsync(shop, Paper(shop));
        Assert.Equal(LedgerResult.Forbidden, await Drawer(shop).AddAsync(a.Id, a.Sales, Paper(shop, number: "B"), None));
        Assert.Equal(LedgerResult.Forbidden, await StepAsync(shop, id, "cleared", box, who: a.Manager));   // he only reads
        Assert.Equal(LedgerResult.Success, (await Drawer(shop).ListAsync(a.Id, a.Manager, null, null, null, null, null, None)).Result);
        Assert.Equal(LedgerResult.Forbidden, (await Drawer(shop).ListAsync(a.Id, a.Sales, null, null, null, null, null, None)).Result);
        // Writing in the books alone does not make a confirmed payment.
        await shop.SqlAsync($"INSERT INTO role_permissions (tenant_id, role_id, permission_key) SELECT '{a.Id.Value}', id, 'finance.post' FROM roles WHERE tenant_id = '{a.Id.Value}' AND name = 'CompanyManager'");
        Assert.Equal(LedgerResult.Success, await StepAsync(shop, id, "deposited", box, who: a.Manager));
        Assert.Equal(LedgerResult.Forbidden, await StepAsync(shop, id, "cleared", box, who: a.Manager));
        Assert.Equal(LedgerResult.InvalidData, await Drawer(shop).AddAsync(a.Id, a.Finance, Paper(shop, number: " "), None));
        Assert.Equal(LedgerResult.NotFound, await Drawer(shop).AddAsync(a.Id, a.Finance, Paper(shop) with { PartyId = Guid.NewGuid() }, None));
        Assert.Equal(LedgerResult.NotFound, await Drawer(shop).MoveAsync(shop.B.Id, shop.B.Finance, id, new ChequeStepRequest(Guid.NewGuid(), "returned", null, "x"), None));
        Assert.Empty((await Drawer(shop).ListAsync(shop.B.Id, shop.B.Finance, null, null, null, null, null, None)).Rows!);
        Assert.Equal(LedgerResult.NotFound, (await Drawer(shop).GetAsync(shop.B.Id, shop.B.Finance, id, None)).Result);
        await using var connection = await shop.App.OpenConnectionAsync();
        foreach (var (tenant, seen) in new[] { (a.Id, 2L), (shop.B.Id, 0L) })
        {
            await using var transaction = await connection.BeginTransactionAsync();
            await using var command = new NpgsqlCommand($"SELECT set_config('app.current_tenant', '{tenant.Value}', true); SELECT count(*) FROM cheque_events", connection, transaction);
            await using var reader = await command.ExecuteReaderAsync();
            await reader.NextResultAsync();
            await reader.ReadAsync();
            Assert.Equal(seen, reader.GetInt64(0));
        }
        Assert.Equal(0L, await shop.EntriesAsync());
    }
}
