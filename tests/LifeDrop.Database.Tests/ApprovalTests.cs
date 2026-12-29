using LifeDrop.Application.Accounting;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Accounting;
using LifeDrop.Infrastructure.Roles;
using Npgsql;
using Xunit;

namespace LifeDrop.Database.Tests;

// Plan step 5.163: the queue of approvals, and the second level that is off until somebody turns it on.
public class ApprovalTests
{
    private static readonly CancellationToken None = CancellationToken.None;
    private static DateOnly Today => ErpShop.Today;

    private static async Task<UserId> SecondFinanceAsync(ErpShop shop)
    {
        var id = Guid.NewGuid();
        await shop.SqlAsync($"INSERT INTO users (id, tenant_id, email) VALUES ('{id}', '{shop.A.Id.Value}', 'finance2@a.test'); INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT tenant_id, '{id}', id FROM roles WHERE tenant_id = '{shop.A.Id.Value}' AND name = 'FinanceManager'");
        return new UserId(id);
    }
    private static async Task<Guid> OrderAsync(ErpShop shop, decimal price, string currency = "IQD")
    {
        var order = new PurchaseOrderRequest(Guid.NewGuid(), null, shop.Supplier, shop.Goods.Main, currency, Today, null, null, [new PurchaseLineRequest(shop.Goods.A, 10, price)]);
        Assert.Equal(LedgerResult.Success, await shop.Buying.SaveOrderAsync(shop.A.Id, shop.A.Finance, order, None));
        Assert.Equal(LedgerResult.Success, await StatusAsync(shop, order.Id, "submitted"));
        return order.Id;
    }
    private static Task<LedgerResult> StatusAsync(ErpShop shop, Guid order, string status, UserId? by = null) => shop.Buying.SetOrderStatusAsync(shop.A.Id, by ?? shop.A.Finance, order, new PurchaseStatusRequest(status, "Because", 1), None);
    private static async Task<string> StateAsync(ErpShop shop, Guid order) => (string)(await shop.SqlAsync($"SELECT status FROM purchase_orders WHERE id = '{order}'"))!;
    private static async Task<Guid> PaymentAsync(ErpShop shop, decimal amount)
    {
        var payment = new SupplierPaymentRequest(Guid.NewGuid(), shop.Supplier, null, (Guid)(await shop.SqlAsync("SELECT id FROM money_accounts WHERE name = 'Box'"))!, amount, "IQD", null, Today, null, null);
        Assert.Equal(LedgerResult.Success, await shop.Owing.AskPaymentAsync(shop.A.Id, shop.A.Finance, payment, None));
        return payment.Id;
    }
    private static async Task<string> AuditAsync(ErpShop shop, Guid document) => (string)(await shop.SqlAsync($"SELECT string_agg(action, ',' ORDER BY occurred_at) FROM audit_logs WHERE entity_id = '{document}' AND action NOT LIKE '%asked' AND action NOT LIKE '%saved'"))!;

    [Fact]
    public async Task OneLevel_IsTheDefaultAndTheQueueFollowsTheDocuments()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var approvals = new Approvals(new PostgresApprovalStore(shop.App), new PostgresPermissionStore(shop.App));
        var (first, second, third) = (await OrderAsync(shop, 100), await OrderAsync(shop, 3, "USD"), await OrderAsync(shop, 50));
        var payment = await PaymentAsync(shop, 700);
        var rows = (await approvals.ListAsync(a.Id, a.Manager, "submitted", null, null, null, None)).Rows!;
        Assert.Equal([payment, third, second, first], rows.Select(r => r.DocumentId));
        Assert.All(rows, r => Assert.Equal((1, 0, "Medica", false), (r.Levels, r.Decisions.Count, r.SupplierName, r.ApprovedByMe)));
        Assert.Equal((30m, "USD", 45_000m), (rows[2].Amount, rows[2].Currency, rows[2].BaseAmount));
        var summary = (await approvals.SummaryAsync(a.Id, a.Finance, None)).Summary!;
        Assert.Equal((4, 0, 0), (summary.Waiting, summary.ApprovedToday, summary.RejectedToday));
        Assert.Equal([new ApprovalMoneyDto("IQD", 2_200), new ApprovalMoneyDto("USD", 30)], summary.WaitingValue);

        // By the queue, by the document, refused with a reason, taken back by the writer.
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await approvals.DecideAsync(a.Id, a.Finance, rows[3].Id, new ApprovalDecisionRequest("approved", null), None));
        Assert.Equal(LedgerResult.Success, await StatusAsync(shop, second, "approved"));
        Assert.Equal(LedgerResult.InvalidData, await approvals.DecideAsync(a.Id, a.Finance, rows[0].Id, new ApprovalDecisionRequest("rejected", " "), None));
        Assert.Equal(LedgerResult.Success, await approvals.DecideAsync(a.Id, a.Finance, rows[0].Id, new ApprovalDecisionRequest("rejected", "Too early"), None));
        Assert.Equal(LedgerResult.Success, await StatusAsync(shop, third, "cancelled"));
        Assert.Equal(("approved", "approved", "cancelled"), (await StateAsync(shop, first), await StateAsync(shop, second), await StateAsync(shop, third)));
        Assert.Equal("rejected:Too early", await shop.SqlAsync("SELECT status || ':' || decision_note FROM supplier_payments"));
        Assert.Equal(LedgerResult.WrongState, await approvals.DecideAsync(a.Id, a.Finance, rows[1].Id, new ApprovalDecisionRequest("approved", null), None));
        rows = (await approvals.ListAsync(a.Id, a.Finance, null, null, null, null, None)).Rows!;
        Assert.Equal(["rejected", "cancelled", "approved", "approved"], rows.Select(r => r.Status));
        Assert.Equal((1, "rejected", "Too early"), (rows[0].Decisions.Single().Level, rows[0].Decisions.Single().Decision, rows[0].Decisions.Single().Note));
        Assert.Equal(("finance@a.test", true), (rows[2].Decisions.Single().By, rows[2].ApprovedByMe));
        summary = (await approvals.SummaryAsync(a.Id, a.Finance, None)).Summary!;
        Assert.Equal((0, 2, 1), (summary.Waiting, summary.ApprovedToday, summary.RejectedToday));
        Assert.Equal(["purchasing.order_submitted,purchasing.order_approved", "purchasing.payment_rejected"], new[] { await AuditAsync(shop, first), await AuditAsync(shop, payment) });
        Assert.Single((await approvals.ListAsync(a.Id, a.Finance, "rejected", "supplier_payment", null, 5, None)).Rows!);
        Assert.Equal(2, (await approvals.ListAsync(a.Id, a.Finance, null, null, rows[1].Seq, null, None)).Rows!.Count);

        // Who may not, another company, and rows that do not change.
        Assert.Equal((LedgerResult.Forbidden, LedgerResult.Forbidden, LedgerResult.Forbidden), ((await approvals.ListAsync(a.Id, a.Sales, null, null, null, null, None)).Result, await approvals.DecideAsync(a.Id, a.Manager, rows[0].Id, new ApprovalDecisionRequest("approved", null), None),
            await approvals.SetRuleAsync(a.Id, a.Manager, "purchase_order", new ApprovalRuleRequest(false, null), None)));
        Assert.Empty((await approvals.ListAsync(shop.B.Id, shop.B.Finance, null, null, null, null, None)).Rows!);
        Assert.Equal(LedgerResult.NotFound, await approvals.DecideAsync(shop.B.Id, shop.B.Finance, rows[0].Id, new ApprovalDecisionRequest("approved", null), None));
        foreach (var sql in new[] { "UPDATE approval_decisions SET note = 'x'", "DELETE FROM approval_requests" }) Assert.Equal("23001", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
        foreach (var sql in new[] { "UPDATE approval_requests SET levels = 2", "UPDATE approval_requests SET status = 'approved' WHERE status = 'rejected'" }) Assert.Equal("LD110", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync(sql))).SqlState);
    }

    [Fact]
    public async Task SecondLevel_AsksForAnotherPersonAboveTheLimit()
    {
        await using var shop = await ErpShop.OpenAsync(started: false);
        var a = shop.A;
        var approvals = new Approvals(new PostgresApprovalStore(shop.App), new PostgresPermissionStore(shop.App));
        var approve = new ApprovalDecisionRequest("approved", null);
        var rule = new ApprovalRuleRequest(true, 40_000);
        Assert.Equal(LedgerResult.WrongState, await approvals.SetRuleAsync(a.Id, a.Finance, "purchase_order", rule, None));   // only one person could approve
        var other = await SecondFinanceAsync(shop);
        foreach (var bad in new[] { ("journal", rule), ("purchase_order", new ApprovalRuleRequest(true, 0)) }) Assert.Equal(LedgerResult.InvalidData, await approvals.SetRuleAsync(a.Id, a.Finance, bad.Item1, bad.Item2, None));
        Assert.Equal(LedgerResult.Success, await approvals.SetRuleAsync(a.Id, a.Finance, "purchase_order", rule, None));
        var rules = (await approvals.RulesAsync(a.Id, a.Manager, None)).Rules!;
        Assert.Equal((2, "purchase_order", true, 40_000m, "finance@a.test"), (rules.Approvers, rules.Rules[0].Kind, rules.Rules[0].SecondLevel, rules.Rules[0].AboveIqd, rules.Rules[0].UpdatedBy));
        Assert.Equal((2, "supplier_payment", false), (rules.Rules.Count, rules.Rules[1].Kind, rules.Rules[1].SecondLevel));
        Assert.Equal(1L, await shop.SqlAsync("SELECT count(*) FROM audit_logs WHERE action = 'approvals.rule_changed' AND entity_id = 'purchase_order: two levels above 40000 IQD'"));

        // Up to the limit one person is enough, a payment too; 30 dollars are 45,000 dinars.
        var (small, dollars, cash) = (await OrderAsync(shop, 4_000), await OrderAsync(shop, 3, "USD"), await PaymentAsync(shop, 900_000));
        Assert.Equal((LedgerResult.Success, LedgerResult.Success), (await StatusAsync(shop, small, "approved"), await shop.Owing.DecidePaymentAsync(a.Id, a.Finance, cash, new PaymentDecisionRequest("approved", null), None)));
        Assert.Equal(("approved", "approved"), (await StateAsync(shop, small), (string)(await shop.SqlAsync("SELECT status FROM supplier_payments"))!));
        foreach (var _ in new[] { 1, 2 }) Assert.Equal(LedgerResult.Success, await StatusAsync(shop, dollars, "approved"));   // the same person twice is one level
        Assert.Equal("submitted", await StateAsync(shop, dollars));
        var waiting = (await approvals.ListAsync(a.Id, a.Finance, "submitted", null, null, null, None)).Rows!.Single();
        Assert.Equal((2, true, 1), (waiting.Levels, waiting.ApprovedByMe, waiting.Decisions.Count));
        Assert.Equal(LedgerResult.Success, await approvals.DecideAsync(a.Id, other, waiting.Id, approve, None));
        Assert.Equal("approved", await StateAsync(shop, dollars));
        Assert.Equal("purchasing.order_submitted,purchasing.order_first_approval,purchasing.order_approved", await AuditAsync(shop, dollars));
        Assert.Equal("created,submitted,first_approval,approved", string.Join(",", (await shop.Buying.GetOrderAsync(a.Id, a.Finance, dollars, None)).Order!.Events.Select(e => e.Action)));

        // A payment with two levels leaves the debt alone until the second one; ten clicks of two people at once are two decisions.
        Assert.Equal(LedgerResult.Success, await approvals.SetRuleAsync(a.Id, a.Finance, "supplier_payment", new ApprovalRuleRequest(true, null), None));
        var paid = await PaymentAsync(shop, 5);
        Assert.Equal(LedgerResult.Success, await shop.Owing.DecidePaymentAsync(a.Id, a.Finance, paid, new PaymentDecisionRequest("approved", null), None));
        Assert.Equal((-900_000m, "purchasing.payment_first_approval"), ((decimal)(await shop.SqlAsync("SELECT sum(amount) FROM supplier_ledger"))!, await AuditAsync(shop, paid)));
        await Task.WhenAll(Enumerable.Range(0, 10).Select(i => shop.Owing.DecidePaymentAsync(a.Id, i % 2 == 0 ? a.Finance : other, paid, new PaymentDecisionRequest("approved", null), None)));
        Assert.Equal((-900_005m, 2L), ((decimal)(await shop.SqlAsync("SELECT sum(amount) FROM supplier_ledger"))!, await shop.SqlAsync($"SELECT count(*) FROM approval_decisions d JOIN approval_requests r ON r.id = d.request_id WHERE r.payment_id = '{paid}'")));

        // The second one refuses: the writer sends it again and both levels start anew.
        var again = await OrderAsync(shop, 90_000);
        Assert.Equal(LedgerResult.Success, await StatusAsync(shop, again, "approved"));
        Assert.Equal(LedgerResult.Success, await StatusAsync(shop, again, "rejected", other));
        Assert.Equal(("rejected", LedgerResult.Success), (await StateAsync(shop, again), await StatusAsync(shop, again, "submitted")));
        waiting = (await approvals.ListAsync(a.Id, other, "submitted", null, null, null, None)).Rows!.Single();
        Assert.Equal((2, 0), (waiting.Levels, waiting.Decisions.Count));
        Assert.Equal("LD110", (await Assert.ThrowsAsync<PostgresException>(() => shop.SqlAsync($"UPDATE purchase_orders SET status = 'approved', approved_by = created_by, approved_at = now() WHERE id = '{again}'"))).SqlState);   // not around the queue
        // Off again: what waits keeps its two levels, what comes needs one.
        Assert.Equal(LedgerResult.Success, await approvals.SetRuleAsync(a.Id, a.Finance, "purchase_order", new ApprovalRuleRequest(false, null), None));
        Assert.Equal(1, (await approvals.ListAsync(a.Id, other, "submitted", null, null, null, None)).Rows!.Where(r => r.DocumentId != again).Append(null).Count());
        var later = await OrderAsync(shop, 90_000);
        Assert.Equal((LedgerResult.Success, "approved"), (await StatusAsync(shop, later, "approved"), await StateAsync(shop, later)));
    }
}
