using LifeDrop.Application.Orders;
using Xunit;

namespace LifeDrop.Application.Tests;

// Plan step 5.105: the payment status of an invoice from its net total and what was paid for it.
public sealed class InvoicePaymentTests
{
    [Theory]
    [InlineData(0.0, 100.0, "unpaid")]
    [InlineData(40.0, 100.0, "partial")]
    [InlineData(100.0, 100.0, "paid")]
    [InlineData(120.0, 100.0, "paid")]   // paid more than owed (a change given back is not modelled): still paid
    public void StatusFollowsWhatIsPaid(double paid, double total, string expected) =>
        Assert.Equal(expected, InvoicePayment.StatusOf((decimal)total, (decimal)paid));
}
