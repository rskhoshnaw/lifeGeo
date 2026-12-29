using LifeDrop.Application.Accounting;
using static LifeDrop.API.Endpoints.TreasuryEndpoints;

namespace LifeDrop.API.Endpoints;

// Credit limit and payment days of a customer (step 5.164): a warning, never a refusal.
public static class CustomerCreditEndpoints
{
    public static void MapCustomerCreditEndpoints(this WebApplication app)
    {
        app.MapGet("/customers/{customerId:guid}/credit", (Guid customerId, HttpContext context, CustomerCredit credit, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            ValueAsync(context, securityState, (tenant, actor) => credit.GetAsync(tenant, actor, customerId, cancellationToken)))
            .WithName("GetCustomerCredit").Describe().Produces<CustomerCreditDto>(200).ProducesProblem(404);

        app.MapPut("/customers/{customerId:guid}/credit", (Guid customerId, CreditTermsRequest request, HttpContext context, CustomerCredit credit, DatabaseSecurityState securityState, CancellationToken cancellationToken) =>
            DoneAsync(context, securityState, (tenant, actor) => credit.SetAsync(tenant, actor, customerId, request, cancellationToken)))
            .WithName("SetCustomerCredit").Describe().Produces(204).ProducesProblem(400).ProducesProblem(404);
    }
}
