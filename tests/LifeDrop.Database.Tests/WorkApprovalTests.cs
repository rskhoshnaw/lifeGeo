using LifeDrop.Application.Accounting;
using LifeDrop.Application.Orders;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using LifeDrop.Infrastructure.Users;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.170: who has to agree to daily work. Without a rule everything is as before; with one, the work waits and is done together with the approval.
public class WorkApprovalTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static WorkApprovals Desk(ErpShop s) => new(new PostgresWorkApprovalStore(s.App), s.Orders, new PostgresGeneralLedgerStore(s.App), new PostgresPermissionStore(s.App));
    private static GeneralLedger Books(ErpShop s) => new(new PostgresGeneralLedgerStore(s.App), new PostgresPermissionStore(s.App), TimeProvider.System);
    private static async Task<Guid> RoleAsync(ErpShop s, string name) => (Guid)(await s.SqlAsync($"SELECT id FROM roles WHERE tenant_id = '{s.A.Id.Value}' AND name = '{name}'"))!;
    private static readonly ApprovalDecisionRequest Yes = new("approved", null);
    private static async Task RuleAsync(ErpShop s, string kind, decimal? above = null, params string[] roles)
    {
        var ids = new List<Guid>();
        foreach (var role in roles) ids.Add(await RoleAsync(s, role));
        Assert.Equal(LedgerResult.Success, await Desk(s).SetRuleAsync(s.A.Id, s.A.Sales, kind, new WorkRuleRequest(true, above, ids), None));
    }
    private static async Task<IReadOnlyList<WorkRequestDto>> RowsAsync(ErpShop s, UserId who, string? status = "submitted") => (await Desk(s).ListAsync(s.A.Id, who, status, null, null, null, null, None)).Rows!;
    private static Task<long> CountAsync(ErpShop s, string sql) => s.SqlAsync(sql).ContinueWith(t => (long)t.Result!);

    [Fact]
    public async Task Rules_OnlyWhoManagesRolesSetsThemAndSomebodyHasToBeLeft()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, desk) = (shop.A, Desk(shop));
        var (_, rules) = await desk.RulesAsync(a.Id, a.Finance, None);
        Assert.Equal([("journal_voucher", false, true), ("order_discount", false, true), ("stock_correction", false, false), ("unbatched_handover", true, false), ("accounting_start", true, true)], rules!.Rules.Select(r => (r.Kind, r.Required, r.MayApprove)));
        Assert.All(rules.Rules, r => Assert.Empty(r.Roles));

        Assert.Equal(LedgerResult.Forbidden, await desk.SetRuleAsync(a.Id, a.Manager, "order_discount", new WorkRuleRequest(true, 5, null), None));
        Assert.Equal(LedgerResult.Forbidden, await desk.SetRuleAsync(a.Id, a.Finance, "stock_correction", new WorkRuleRequest(true, null, null), None));   // he sets only what is about money
        Assert.Equal(LedgerResult.InvalidData, await desk.SetRuleAsync(a.Id, a.Sales, "stock_correction", new WorkRuleRequest(true, 5, null), None));   // no limit there
        Assert.Equal(LedgerResult.InvalidData, await desk.SetRuleAsync(a.Id, a.Sales, "order_discount", new WorkRuleRequest(true, 5, [Guid.NewGuid()]), None));
        var other = (Guid)(await shop.Db.SqlAsync(shop.B.Id.Value, $"SELECT id FROM roles WHERE tenant_id = '{shop.B.Id.Value}' AND name = 'FinanceManager'"))!;
        Assert.Equal(LedgerResult.InvalidData, await desk.SetRuleAsync(a.Id, a.Sales, "order_discount", new WorkRuleRequest(true, 5, [other]), None));   // a role of another company
        Assert.Equal(LedgerResult.WrongState, await desk.SetRuleAsync(a.Id, a.Sales, "order_discount", new WorkRuleRequest(true, 5, [await RoleAsync(shop, "SalesRep")]), None));   // nobody has it
        Assert.Equal(LedgerResult.Success, await desk.SetRuleAsync(a.Id, a.Sales, "order_discount", new WorkRuleRequest(true, 5, [await RoleAsync(shop, "SalesManager")]), None));

        var rule = (await desk.RulesAsync(a.Id, a.Sales, None)).Rules!.Rules.Single(r => r.Kind == "order_discount");
        Assert.Equal((true, 5m, "SalesManager", 1, true), (rule.Required, rule.Above, rule.Roles.Single().Name, rule.Approvers, rule.MayApprove));
        var users = new PostgresUserDirectoryStore(shop.App);
        Assert.Contains("order_discount", (await users.GetCurrentAsync(a.Id, a.Sales, None))!.Approves!);
        Assert.DoesNotContain("order_discount", (await users.GetCurrentAsync(a.Id, a.Finance, None))!.Approves!);
        Assert.Empty((await desk.RulesAsync(shop.B.Id, shop.B.Finance, None)).Rules!.Rules.SelectMany(r => r.Roles));   // the other company keeps its own
    }

    [Fact]
    public async Task Discount_WaitsAndIsGivenWithTheApproval()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, desk) = (shop.A, Desk(shop));
        await shop.BuyAsync("IQD", (shop.Goods.B, 40, 0, 1000));
        var order = await shop.SellAsync(shop.Goods.B, 10, 5000, onTheWay: false);
        FinalizeOrderRequest With(decimal percent) => new(percent, [new FinalizeLineRequest(1, 0, "L1", ErpShop.Today.AddYears(1))]);
        Task<OrderResult> Now(UserId who, decimal percent) => shop.Orders.FinalizeAsync(a.Id, who, order, percent, With(percent).Lines!, null, None);
        Task<LedgerResult> Ask(Guid id, decimal percent) => desk.CreateAsync(a.Id, a.Sales, new CreateWorkRequest(id, "order_discount", "Good customer", OrderId: order, Finalize: With(percent)), None);
        Assert.Equal(OrderResult.Success, await Now(a.Sales, 12));   // no rule: as before
        await RuleAsync(shop, "order_discount", 5);
        Assert.Equal(OrderResult.Success, await Now(a.Sales, 12));   // not more than was agreed before
        Assert.Equal(OrderResult.Success, await Now(a.Sales, 4));
        Assert.Equal(OrderResult.Success, await Now(a.Sales, 5));
        Assert.Equal(OrderResult.ApprovalRequired, await Now(a.Sales, 5.01m));
        Assert.Equal(OrderResult.Success, await Now(a.Finance, 6));   // who may approve it does not have to ask
        Assert.Equal(OrderResult.Success, await Now(a.Sales, 0));

        var id = Guid.NewGuid();
        Assert.Equal(LedgerResult.Forbidden, await desk.CreateAsync(a.Id, shop.Driver, new CreateWorkRequest(id, "order_discount", null, OrderId: order, Finalize: With(20)), None));
        Assert.Equal([LedgerResult.Success, LedgerResult.Success], await Task.WhenAll(Ask(id, 20), Ask(id, 20)));
        Assert.Equal(LedgerResult.WrongState, await Ask(Guid.NewGuid(), 25));   // one at a time
        Assert.Equal(1L, await CountAsync(shop, "SELECT count(*) FROM work_requests"));
        Assert.Equal(0m, await shop.SqlAsync($"SELECT discount_percent FROM orders WHERE id = '{order}'"));
        Assert.Equal(false, await shop.SqlAsync($"SELECT close_work_request('{a.Id.Value}', '{id}', 'approved', NULL, '{a.Sales.Value}')"));   // the database asks again who decides
        var row = Assert.Single(await RowsAsync(shop, a.Finance));
        Assert.Equal((20m, 40000m, "IQD", "Good customer", true, false), (row.Percent, row.Amount, row.Currency, row.Reason, row.MayDecide, row.Mine));
        Assert.Equal((true, false), (Assert.Single(await RowsAsync(shop, a.Sales)).Mine, (await RowsAsync(shop, a.Sales)).Single().MayDecide));
        Assert.Empty(await RowsAsync(shop, shop.Driver));
        Assert.Equal(1L, await CountAsync(shop, $"SELECT count(*) FROM notifications WHERE kind = 'approval.new' AND user_id = '{a.Finance.Value}' AND entity_id = '{id}'"));

        Assert.Equal(LedgerResult.Forbidden, await desk.DecideAsync(a.Id, a.Sales, id, Yes, None));
        Assert.Equal(LedgerResult.NotFound, await desk.DecideAsync(shop.B.Id, shop.B.Finance, id, Yes, None));
        Assert.Equal(LedgerResult.InvalidData, await desk.DecideAsync(a.Id, a.Finance, id, new ApprovalDecisionRequest("rejected", " "), None));
        // Twice at once: one does it.
        Assert.Equal([LedgerResult.Success, LedgerResult.WrongState], (await Task.WhenAll(desk.DecideAsync(a.Id, a.Finance, id, Yes, None), desk.DecideAsync(a.Id, a.Finance, id, Yes, None))).Order());
        Assert.Equal((20m, 40000m), (await shop.SqlAsync($"SELECT discount_percent FROM orders WHERE id = '{order}'"), await shop.SqlAsync($"SELECT sum(amount) FROM customer_ledger WHERE order_id = '{order}'")));
        Assert.Equal(a.Sales.Value, await shop.SqlAsync($"SELECT finalized_by FROM orders WHERE id = '{order}'"));
        Assert.Equal(1L, await CountAsync(shop, $"SELECT count(*) FROM notifications WHERE kind = 'approval.decided' AND user_id = '{a.Sales.Value}'"));

        // Refused, taken back, and the order that goes on.
        var second = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await Ask(second, 30));
        Assert.Equal(LedgerResult.Success, await desk.DecideAsync(a.Id, a.Finance, second, new ApprovalDecisionRequest("rejected", "Too much"), None));
        var third = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await Ask(third, 30));
        Assert.Equal(LedgerResult.NotFound, await desk.CancelAsync(a.Id, a.Finance, third, None));
        Assert.Equal(LedgerResult.Success, await desk.CancelAsync(a.Id, a.Sales, third, None));
        Assert.Equal(LedgerResult.Success, await Ask(Guid.NewGuid(), 30));
        await shop.SendAsync(order, 10);
        Assert.Equal((0L, 2L, 20m), (await CountAsync(shop, "SELECT count(*) FROM work_requests WHERE status = 'submitted'"), await CountAsync(shop, "SELECT count(*) FROM work_requests WHERE status = 'cancelled'"), await shop.SqlAsync($"SELECT discount_percent FROM orders WHERE id = '{order}'")));
        // What was decided stays as it is.
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("UPDATE work_requests SET status = 'rejected'"));
        await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync("DELETE FROM work_requests"));
    }

    [Fact]
    public async Task Voucher_IsPostedByTheApprovalAndAChangedDraftAsksAgain()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, desk, books) = (shop.A, Desk(shop), Books(shop));
        await shop.SqlAsync($"INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT '{a.Id.Value}', '{a.Sales.Value}', id FROM roles WHERE tenant_id = '{a.Id.Value}' AND name = 'CompanyManager'; INSERT INTO role_permissions (tenant_id, role_id, permission_key) SELECT '{a.Id.Value}', id, 'finance.post' FROM roles WHERE tenant_id = '{a.Id.Value}' AND name = 'SalesManager' ON CONFLICT DO NOTHING");
        Assert.Equal(AccountingResult.Success, await new AccountingFoundation(new PostgresAccountingFoundationStore(shop.App), new PostgresPermissionStore(shop.App), TimeProvider.System).CreateYearAsync(a.Id, a.Finance, new CreateFiscalYearRequest(ErpShop.Today.Year), None));
        await RuleAsync(shop, "journal_voucher", 100000, "FinanceManager");
        var (debit, credit) = ((Guid)(await shop.SqlAsync("SELECT id FROM gl_accounts WHERE code LIKE '6%' AND NOT is_group AND manual_posting AND currency IS NULL ORDER BY code LIMIT 1"))!, (Guid)(await shop.SqlAsync("SELECT id FROM gl_accounts WHERE code LIKE '3%' AND NOT is_group AND manual_posting AND currency IS NULL ORDER BY code LIMIT 1"))!);
        async Task<Guid> DraftAsync(decimal amount, string currency = "IQD", Guid? id = null, int? version = null)
        {
            var draft = new SaveJournalDraftRequest(id ?? Guid.NewGuid(), ErpShop.Today, "Rent", null, [new JournalDraftLine(debit, currency, amount, 0), new JournalDraftLine(credit, currency, 0, amount)], version);
            Assert.Equal(LedgerResult.Success, (await books.SaveDraftAsync(a.Id, a.Sales, draft, None)).Result);
            return draft.Id;
        }
        Assert.Equal(LedgerResult.Success, (await books.PostDraftAsync(a.Id, a.Sales, await DraftAsync(100000), 1, None)).Result);
        var big = await DraftAsync(100, "USD");   // 150000 with the rate of the day
        Assert.Equal(LedgerResult.ApprovalRequired, (await books.PostDraftAsync(a.Id, a.Sales, big, 1, None)).Result);
        var id = Guid.NewGuid();
        Assert.Equal(LedgerResult.VersionConflict, await desk.CreateAsync(a.Id, a.Sales, new CreateWorkRequest(id, "journal_voucher", null, DraftId: big, Version: 9), None));
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, a.Sales, new CreateWorkRequest(id, "journal_voucher", null, DraftId: big, Version: 1), None));
        var row = Assert.Single(await RowsAsync(shop, a.Finance));
        Assert.Equal(("Rent", 150000m, 2, 100m, ErpShop.Today), (row.Title, row.Amount, row.Lines.Count, row.Lines[0].Debit, row.Date));
        // The draft is changed meanwhile: what the manager saw is not what would be posted.
        await DraftAsync(200, "USD", big, 1);
        Assert.Equal(LedgerResult.WrongState, await desk.DecideAsync(a.Id, a.Finance, id, Yes, None));
        var again = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, a.Sales, new CreateWorkRequest(again, "journal_voucher", null, DraftId: big, Version: 2), None));
        var before = await CountAsync(shop, "SELECT count(*) FROM journal_entries");
        Assert.Contains(LedgerResult.Success, await Task.WhenAll(desk.DecideAsync(a.Id, a.Finance, again, Yes, None), desk.DecideAsync(a.Id, a.Finance, again, Yes, None)));   // the second one finds the voucher or the closed request
        Assert.Equal(before + 1, await CountAsync(shop, "SELECT count(*) FROM journal_entries"));
        Assert.Equal("approved", await shop.SqlAsync($"SELECT status FROM work_requests WHERE id = '{again}'"));
        Assert.Equal(300000m, await shop.SqlAsync($"SELECT sum(debit) FROM journal_lines WHERE account_id = '{debit}' AND currency = 'USD'"));

        // Refused by the books (the month is closed): the request goes on waiting, nothing is half done.
        var late = await DraftAsync(300, "USD");
        var third = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, a.Sales, new CreateWorkRequest(third, "journal_voucher", null, DraftId: late, Version: 1), None));
        await shop.SqlAsync($"UPDATE fiscal_periods SET status = 'closed' WHERE '{ErpShop.Today:yyyy-MM-dd}' BETWEEN starts_on AND ends_on");
        Assert.Equal(LedgerResult.PeriodNotOpen, await desk.DecideAsync(a.Id, a.Finance, third, Yes, None));
        Assert.Equal("submitted", await shop.SqlAsync($"SELECT status FROM work_requests WHERE id = '{third}'"));
    }

    [Fact]
    public async Task StockCorrection_AddsTheDifferenceThatWasFound()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, g, desk) = (shop.A, shop.Goods, Desk(shop));
        await shop.BuyAsync("IQD", (g.B, 40, 0, 1000));
        Task<OrderResult> CountNow(UserId who, decimal quantity) => shop.Orders.SetStockAsync(a.Id, who, g.Main, g.B, quantity, null, None);
        Task<decimal> Stock() => shop.SqlAsync($"SELECT quantity FROM warehouse_stock WHERE warehouse_id = '{g.Main}' AND product_id = '{g.B}'").ContinueWith(t => (decimal)t.Result!);
        Assert.Equal(OrderResult.Success, await CountNow(g.Worker, 39));
        await RuleAsync(shop, "stock_correction");
        Assert.Equal(OrderResult.ApprovalRequired, await CountNow(g.Worker, 35));
        Assert.Equal(OrderResult.Success, await CountNow(g.Worker, 39));   // the same figure corrects nothing
        Assert.Equal(OrderResult.ApprovalRequired, await shop.Orders.WriteOffAsync(a.Id, g.Worker, g.Main, g.B, 2, "damaged", null, null, None));
        Assert.Equal(39m, await Stock());
        CreateWorkRequest Ask(Guid id, Guid warehouse, SetStockRequest? count, WriteOffRequest? off = null) => new(id, "stock_correction", null, WarehouseId: warehouse, ProductId: g.B, Count: count, WriteOff: off);
        var id = Guid.NewGuid();
        Assert.Equal(LedgerResult.InvalidData, await desk.CreateAsync(a.Id, g.Worker, Ask(id, g.Main, null), None));
        Assert.Equal(LedgerResult.NotFound, await desk.CreateAsync(a.Id, g.Worker, Ask(id, g.Branch, new SetStockRequest(1)), None));   // not his warehouse
        Assert.Equal(LedgerResult.Forbidden, await desk.CreateAsync(a.Id, shop.Driver, Ask(id, g.Main, new SetStockRequest(1)), None));
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, g.Worker, Ask(id, g.Main, new SetStockRequest(35)), None));
        var row = Assert.Single(await RowsAsync(shop, a.Sales));
        Assert.Equal((39m, 35m, "count", null), (row.From, row.To, row.Action, row.Amount));
        await shop.SellAsync(g.B, 10, 5000);   // the work goes on meanwhile
        Assert.Equal(29m, await Stock());
        Assert.Equal(LedgerResult.Forbidden, await desk.DecideAsync(a.Id, a.Finance, id, Yes, None));
        Assert.Equal(LedgerResult.Success, await desk.DecideAsync(a.Id, a.Sales, id, Yes, None));
        Assert.Equal(25m, await Stock());   // 4 were missing
        var off = Guid.NewGuid();
        Assert.Equal(LedgerResult.StockGone, await desk.CreateAsync(a.Id, g.Worker, Ask(off, g.Main, null, new WriteOffRequest(26, "damaged", null)), None));
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, g.Worker, Ask(off, g.Main, null, new WriteOffRequest(20, "damaged", "Wet")), None));
        Assert.Equal((25m, 5m, "damaged"), ((await RowsAsync(shop, a.Sales)).Single().From, (await RowsAsync(shop, a.Sales)).Single().To, (await RowsAsync(shop, a.Sales)).Single().Action));
        await shop.SellAsync(g.B, 10, 5000);
        Assert.Equal(LedgerResult.WrongState, await desk.DecideAsync(a.Id, a.Sales, off, Yes, None));   // not enough left: it goes on waiting
        Assert.Equal((15m, "submitted"), (await Stock(), await shop.SqlAsync($"SELECT status FROM work_requests WHERE id = '{off}'")));
        await shop.ReconcileAsync();
    }

    [Fact]
    public async Task GoodsWithoutABatch_TheChosenRoleLetsThemGo()
    {
        await using var shop = await ErpShop.OpenAsync();
        var (a, g, desk) = (shop.A, shop.Goods, Desk(shop));
        // Stock from the time before batches: 20 pieces with no batch.
        await shop.SqlAsync($"INSERT INTO warehouse_stock (tenant_id, warehouse_id, product_id, quantity, updated_by) VALUES ('{a.Id.Value}', '{g.Main}', '{g.A}', 20, '{g.Worker.Value}')");
        async Task<Guid> ReadyAsync()
        {
            var order = await shop.SellAsync(g.A, 2, 5000, onTheWay: false);
            Assert.Equal(OrderResult.Success, await shop.Orders.StartPreparingAsync(a.Id, g.Worker, order, None));
            Assert.Equal(OrderResult.Success, await shop.Orders.MarkReadyAsync(a.Id, g.Worker, order, [new PreparedLineRequest(1, 2)], None));
            return order;
        }
        Task<OrderResult> Go(Guid order, UserId who, bool approve = false) => shop.Orders.HandOverAsync(a.Id, who, order, shop.Driver.Value, None, approve);
        var first = await ReadyAsync();
        Assert.Equal(OrderResult.UnbatchedApprovalRequired, await Go(first, g.Worker));
        Assert.Equal(OrderResult.Forbidden, await Go(first, g.Worker, true));   // until a role is chosen: whoever manages the warehouses
        await RuleAsync(shop, "unbatched_handover", null, "WarehouseManager");
        Assert.Equal(OrderResult.Success, await Go(first, g.Worker, true));

        await RuleAsync(shop, "unbatched_handover", null, "CompanyManager");
        var second = await ReadyAsync();
        Assert.Equal(OrderResult.Forbidden, await Go(second, g.Worker, true));
        var id = Guid.NewGuid();
        Assert.Equal(LedgerResult.Success, await desk.CreateAsync(a.Id, g.Worker, new CreateWorkRequest(id, "unbatched_handover", null, OrderId: second), None));
        Assert.Equal(OrderResult.UnbatchedApprovalRequired, await Go(second, g.Worker));   // asking is not enough
        Assert.Equal(LedgerResult.Forbidden, await desk.DecideAsync(a.Id, g.Worker, id, Yes, None));
        Assert.Equal(LedgerResult.Success, await desk.DecideAsync(a.Id, a.Manager, id, Yes, None));
        Assert.Equal(OrderResult.Success, await Go(second, g.Worker));
        Assert.Equal(1L, await CountAsync(shop, $"SELECT count(*) FROM stock_movements WHERE ref_id = '{second}' AND note = 'unbatched stock approved by {a.Manager.Value}'"));
        Assert.Equal(OrderResult.UnbatchedApprovalRequired, await Go(await ReadyAsync(), g.Worker));   // for that order only
    }

    [Fact]
    public async Task Start_OnlyByTheChosenRoleAndNotBeforeThePlannedMonth()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var (a, desk) = (shop.A, Desk(shop));
        var books = new Opening(new PostgresOpeningStore(shop.App), new PostgresPermissionStore(shop.App), new PostgresWorkApprovalStore(shop.App));
        var next = new DateOnly(ErpShop.Today.Year, ErpShop.Today.Month, 1).AddMonths(1);
        Assert.Equal(LedgerResult.InvalidData, await desk.SetPlannedStartAsync(a.Id, a.Finance, new PlannedStartRequest(next.AddDays(1)), None));
        Assert.Equal(LedgerResult.Forbidden, await desk.SetPlannedStartAsync(a.Id, a.Manager, new PlannedStartRequest(next), None));
        Assert.Equal(LedgerResult.Success, await desk.SetPlannedStartAsync(a.Id, a.Finance, new PlannedStartRequest(next), None));
        Assert.Equal(next, (await desk.RulesAsync(a.Id, a.Finance, None)).Rules!.PlannedStart);
        Assert.True((await books.PreviewAsync(a.Id, a.Finance, new OpeningRequest(null), None)).Report!.Problems.Single(p => p.Key == "before_planned").Blocking);
        Assert.Equal(LedgerResult.WrongState, await books.StartAsync(a.Id, a.Finance, new OpeningRequest(null), None));
        Assert.Equal(false, await shop.SqlAsync("SELECT posting_enabled FROM accounting_settings"));
        Assert.Equal(LedgerResult.Success, await desk.SetPlannedStartAsync(a.Id, a.Sales, new PlannedStartRequest(next.AddMonths(-1)), None));

        await RuleAsync(shop, "accounting_start", null, "CompanyManager");
        Assert.Equal(LedgerResult.Forbidden, await books.StartAsync(a.Id, a.Finance, new OpeningRequest(null), None));
        Assert.Equal(LedgerResult.Success, await books.StartAsync(a.Id, a.Manager, new OpeningRequest(null), None));
        Assert.Equal(LedgerResult.WrongState, await desk.SetPlannedStartAsync(a.Id, a.Finance, new PlannedStartRequest(next), None));   // it runs already
        Assert.NotEqual(true, await shop.Db.SqlAsync(shop.B.Id.Value, "SELECT posting_enabled FROM accounting_settings"));
    }

    [Fact]
    public async Task Tables_AreClosedToTheOtherCompany()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        await RuleAsync(shop, "order_discount", 5, "SalesManager");
        await shop.BuyAsync("IQD", (shop.Goods.B, 5, 0, 1000));
        Assert.Equal(LedgerResult.Success, await Desk(shop).CreateAsync(shop.A.Id, shop.Goods.Worker, new CreateWorkRequest(Guid.NewGuid(), "stock_correction", null, WarehouseId: shop.Goods.Main, ProductId: shop.Goods.B, Count: new SetStockRequest(4)), None));
        await using var connection = await shop.App.OpenConnectionAsync();
        foreach (var (tenant, seen) in new[] { (shop.A.Id, 1L), (shop.B.Id, 0L) })
            foreach (var table in new[] { "work_rules", "work_rule_roles", "work_requests" })
            {
                await using var transaction = await connection.BeginTransactionAsync();
                await using var command = new NpgsqlCommand($"SELECT set_config('app.current_tenant', '{tenant.Value}', true); SELECT count(*) FROM {table}", connection, transaction);
                await using var reader = await command.ExecuteReaderAsync();
                await reader.NextResultAsync();
                await reader.ReadAsync();
                Assert.Equal((table, seen), (table, reader.GetInt64(0)));
            }
    }
}
