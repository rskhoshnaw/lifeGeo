using LifeDrop.Domain.Common;

namespace LifeDrop.Database.Tests;

// A company with a finance manager, a company manager and a sales manager, for the ERP tests.
internal sealed record ErpCompany(TenantId Id, UserId Finance, UserId Manager, UserId Sales)
{
    public static async Task<ErpCompany> AddAsync(MigratedSchema db, string code)
    {
        Guid tenant = Guid.NewGuid(), finance = Guid.NewGuid(), manager = Guid.NewGuid(), sales = Guid.NewGuid();
        await db.SqlAsync(tenant, $"""
            INSERT INTO tenants (id, name, code) VALUES ('{tenant}', 'Company {code}', '{code}');
            INSERT INTO users (id, tenant_id, email) VALUES ('{finance}', '{tenant}', 'finance@{code}.test'), ('{manager}', '{tenant}', 'manager@{code}.test'), ('{sales}', '{tenant}', 'sales@{code}.test');
            SELECT seed_default_roles('{tenant}');
            INSERT INTO user_roles (tenant_id, user_id, role_id)
            SELECT '{tenant}', u.id, r.id FROM (VALUES ('{finance}'::uuid, 'FinanceManager'), ('{manager}'::uuid, 'CompanyManager'), ('{sales}'::uuid, 'SalesManager')) u(id, role) JOIN roles r ON r.tenant_id = '{tenant}' AND r.name = u.role;
            """);
        return new ErpCompany(new TenantId(tenant), new UserId(finance), new UserId(manager), new UserId(sales));
    }
}
