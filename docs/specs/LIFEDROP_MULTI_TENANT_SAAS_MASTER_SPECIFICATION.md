# TASK: CREATE THE OFFICIAL LIFEDROP MULTI-TENANT SAAS MASTER SPECIFICATION

> ## به‌روزرسانی ۲۰۲۶-۱۲-۲۸: وضعیت و تصمیم‌ها
>
> متن پایین نیازمندی مالک است و کلمه‌ای از آن عوض نشده؛ فقط عنوان‌ها قالب گرفته‌اند. جدول زیر مرور کوتاه است، نه مقایسهٔ ردیف به ردیف؛ آن مقایسه کار پرامپت ۱ در `docs/NEXT-CHAT-PROMPTS.md` است.
>
> **ترتیب:** اول ERP (پرامپت ۳)، بعد این سند. هیچ بخش SaaS قبل از تأیید مالک ساخته نمی‌شود.
>
> | بخش سند | در سیستم فعلی |
> |---|---|
> | ۳ جدایی شرکت‌ها | تصمیم D15: هر شرکت یک سرور و دیتابیس جدا، با `tenant_id` و RLS در جدول‌ها. با پیشنهاد سند (دیتابیس جدا برای هر tenant) یکی است. |
> | ۴ ثبت مرکزی tenant | نیست. `GET /platform/tenants` فقط شرکت‌های همان سرور را می‌شناسد. |
> | ۵ شرکت اول | هست: کد `lifedrops`، دامنهٔ `lifegeotracking.com`. |
> | ۶ یک اپ و پیدا کردن سرور | بخشی هست: اپ از کد شرکت به `https://<code>.<دامنه>` می‌رود و `GET /company-config/{code}` را می‌خواند (`CompanyDirectory.cs`). سرویس مرکزی، نسخهٔ تنظیمات و حداقل نسخهٔ اپ نیست. |
> | ۷ وب | بخشی هست: ورود با کد شرکت و لینک `?company=`. زیردامنهٔ جدا برای پنل هر شرکت نیست. |
> | ۸ مدیر پلتفرم | بخشی هست: ساخت، توقف و پروفایل شرکت، و audit جدا. اشتراک، سقف‌ها، سلامت و پشتیبان هر شرکت در پنل نیست. |
> | ۲ و ۹ چند شرکت و شعبه زیر یک tenant | نیست. اثرش روی جدول‌های حسابداری در پرامپت ۳ پرسیده می‌شود، تا بعداً بازنویسی لازم نشود. |
> | ۱۰ ماژول‌ها | بخشی هست: `tenants.hidden_modules` دکمه‌ها را در پنل و اپ پنهان می‌کند. پنهان بودن امنیت نیست؛ در کد جایی پیدا نشد که سرور به‌خاطر آن درخواست را رد کند. وابستگی ماژول‌ها و اشتراک نیست. |
> | ۱۵ حسابداری و انبار | کار پرامپت ۳ (ردیف ۵.۱۴۶). |
> | ۱۹ سندهای `docs/MultiTenant/` | هیچ‌کدام ساخته نشده است. |

---

You are acting as a Principal Software Architect, SaaS Infrastructure Architect, ERP Solution Architect, Database Architect, and Mobile Application Architect.

Your task is to create a comprehensive technical specification document named:

LIFEDROP_MULTI_TENANT_SAAS_MASTER_SPECIFICATION.md

Save this file inside the existing project documentation directory:

docs/

This document will serve as the official architectural reference for transforming the existing LifeDrop ERP into a commercial, scalable, multi-tenant SaaS ERP platform.

It must be compatible with the existing LifeDrop ERP architecture, database, backend, frontend, mobile application, and previously implemented features.

IMPORTANT: This is not a greenfield project. The existing LifeDrop system is already operational and contains valuable business data, application features, workflows, integrations, and user accounts.

The objective is to evolve the existing system without losing, deleting, or unnecessarily breaking any existing functionality or data.

## 1. PROJECT VISION AND ARCHITECTURAL OBJECTIVES

Transform LifeDrop from a company-specific ERP into a commercial Multi-Tenant ERP SaaS Platform.

The platform must support multiple independent businesses using:

One shared web ERP application.
One shared mobile application.
A centralized platform management system.
Independent tenant environments.
Configurable business modules.
Flexible company, branch, and warehouse structures.
Independent tenant databases and infrastructure where required.

The platform must be commercially deployable to businesses operating in different industries.

However, the existing LifeDrop company must remain the first production tenant and retain its current functionality and data.

The platform must be modular, scalable, secure, maintainable, and suitable for future expansion.

## 2. FUNDAMENTAL TENANCY STRUCTURE

Implement the following hierarchical architecture:

Platform

Tenant
Company
Branch
Warehouse
Users
Customers
Suppliers
Products
Sales
Accounting
Inventory
Operations

Define the following entities clearly:

Platform The entire LifeDrop SaaS ecosystem, managed by the platform owner and development team.

Tenant An independent customer workspace with isolated business information, users, configurations, subscriptions, and enabled modules.

Company A legal or operational business belonging to a tenant.

Branch A physical or operational location belonging to a company.

Warehouse An inventory location belonging to a company or branch, according to the business configuration.

One tenant must support one or multiple companies.

Each company must support one or multiple branches and warehouses.

Tenant data must never be accessible to another tenant.

Do not confuse Tenant, Company, Branch, and Warehouse identifiers or relationships.

## 3. TENANT INFRASTRUCTURE AND DATABASE ISOLATION

The architecture must support:

Dedicated database per tenant.
Dedicated backend/API deployment per tenant.
Shared infrastructure where appropriate.
Hybrid deployment models.
Independent tenant backups.
Independent tenant restoration.
Independent tenant configurations.
Independent monitoring.
Tenant-specific migration management.
Tenant-specific deployment status.

Use a dedicated database per tenant as the preferred initial target architecture, while evaluating operational costs and scalability.

The architecture must allow future infrastructure expansion without requiring a complete application rewrite.

Every tenant must have a secure mapping to its approved database and backend infrastructure.

Database credentials and connection strings must remain on trusted backend infrastructure.

Never expose database credentials to web browsers or mobile applications.

Document the differences between:

Shared application and isolated databases.
Dedicated application and dedicated database.
Hybrid SaaS deployment.

Recommend a practical deployment model for LifeDrop and explain the trade-offs.

## 4. CENTRAL TENANT REGISTRY

Create a centralized Tenant Registry and Discovery Service.

This service is the control plane for the entire platform.

It must maintain:

Tenant ID.
Tenant code.
Tenant name.
Tenant status.
API endpoint.
Infrastructure assignment.
Database connection reference.
Configuration version.
Deployment type.
Enabled modules.
Subscription information.
Tenant limits.
Supported languages.
Branding configuration.
Minimum supported application version.
Provisioning status.
Creation and modification timestamps.

Tenant codes must be unique and permanently associated with their tenant identity unless an explicitly controlled administrative migration is performed.

The registry must support:

Tenant registration.
Tenant activation.
Tenant suspension.
Tenant deactivation.
Server reassignment.
Configuration updates.
Infrastructure migration.
Tenant provisioning.
Tenant health monitoring.

## 5. EXISTING LIFEDROP TENANT

The existing LifeDrop company must become the first official tenant.

Preserve the following identity:

Tenant Code:

lifedrops

Existing Website:

https://lifegeotracking.com

The current website, application, authentication, APIs, database records, and integrations must continue operating.

Do not create a new empty tenant and abandon the existing database.

Instead:

Inspect the current database.
Identify existing company and business records.
Design the tenant mapping.
Associate existing data with the LifeDrop tenant.
Preserve existing identifiers and field names.
Implement migration scripts where necessary.
Validate all existing business relationships.
Test the migrated environment before production activation.

## 6. ONE SHARED MOBILE APPLICATION WITH DYNAMIC SERVER DISCOVERY

THIS IS ONE OF THE MOST IMPORTANT REQUIREMENTS.

LifeDrop must have one shared mobile application for all customers.

We must never need to publish a new mobile application simply because:

A new tenant is registered.
A new company joins the platform.
A tenant receives a different server.
An existing tenant changes its approved API endpoint.
An existing supported module is activated.
Tenant branding or configuration changes.

Implement:

Central Tenant Discovery & Dynamic Server Routing

Expected workflow:

User opens the LifeDrop mobile application.
User enters their company code.
The application contacts a stable central Tenant Discovery API.
The central service validates the company code.
The service returns the approved tenant configuration.
The application establishes a connection to the assigned tenant API.
Authentication occurs against the appropriate tenant.
The application loads tenant-specific settings.
The application retrieves the enabled modules and user permissions.
The appropriate management or field operations workspace is displayed.

Example:

Tenant Code: lifedrops

API Endpoint:

https://lifegeotracking.com/api

Future customers may have different approved server endpoints.

The shared mobile application must discover these endpoints dynamically.

Do not hardcode tenant-specific server URLs in the application.

### 6.1 Tenant Discovery API

Design suitable endpoints, adapting them to the existing backend:

POST /api/tenant-discovery/resolve
GET /api/tenant-discovery/config
GET /api/tenant-discovery/status

The discovery response may include:

Tenant ID.
Tenant code.
Tenant status.
Approved API base URL.
Configuration version.
Enabled modules.
Branding.
Supported languages.
Default language.
Minimum supported app version.
Authentication configuration.

These are proposed API contracts, not mandatory endpoint names if the existing architecture uses another convention.

### 6.2 Dynamic Server Routing

The mobile application must:

Support multiple tenant API endpoints.
Validate approved server destinations.
Support secure HTTPS/TLS connections.
Maintain tenant-specific sessions.
Clear tenant-specific cache when switching tenants.
Handle unavailable tenant servers.
Handle expired configurations.
Refresh configuration securely.
Handle configuration version changes.
Avoid exposing private infrastructure credentials.
Prevent unauthorized endpoint redirection.

Never trust a server address supplied directly by an unauthenticated user.

Only connect to destinations authorized by the trusted platform registry.

### 6.3 No-Update Principle

Adding a new tenant, changing a server endpoint, updating branding, or enabling an already-supported module must not require a new application release.

However, a genuinely new native capability that is absent from the installed application may require an app update.

Implement remote configuration and version compatibility to maximize functionality without unnecessary releases.

Document this distinction clearly.

## 7. WEB APPLICATION TENANT RESOLUTION

The web ERP must support the same multi-tenant architecture.

Preserve the existing domain:

https://lifegeotracking.com

Support future access methods:

Company code.
Tenant-specific subdomain.
Custom domain.

Examples:

lifegeotracking.com
customer-a.example.com
customer-b.example.com

These are architectural examples only.

The platform must centrally manage domain-to-tenant mapping.

The web application must resolve the tenant before loading tenant-specific business data.

All backend requests must independently verify the authenticated tenant context.

Do not rely on frontend tenant selection as a security mechanism.

## 8. PLATFORM SUPER ADMIN

Create a central Platform Super Admin capability.

This role belongs exclusively to the platform owner and authorized development administrators.

The Platform Super Admin must be able to:

Register new tenants.
Generate unique tenant codes.
Assign tenant infrastructure.
Configure API endpoints.
Assign databases.
Provision new environments.
Activate or suspend tenants.
Manage subscriptions.
Assign available modules.
Configure tenant limits.
Monitor infrastructure.
View system health.
Manage platform-level settings.
Manage configuration versions.
Monitor migrations.
Manage tenant backups.
Review platform audit logs.

Implement a dedicated administrative dashboard.

Platform Super Admin permissions must be independent from tenant-level permissions.

## 9. TENANT SUPER ADMIN

Every tenant must have its own Tenant Super Admin.

Tenant Super Admin is responsible for managing only their own tenant.

Capabilities include:

Company management.
Branch management.
Warehouse management.
User management.
Role and permission management.
Available module configuration.
Accounting configuration.
Inventory configuration.
Currency configuration.
Operational settings.
Reporting permissions.
Approval workflows.

Tenant Super Admin must never be able to access another tenant's information or platform infrastructure administration.

## 10. FEATURE MANAGEMENT & MODULE ENTITLEMENTS

Create a centralized Feature Management system.

The platform must support enabling and disabling individual modules for each tenant.

Example module catalog:

Executive Dashboard.
Sales Management.
Customer Management.
Product Management.
Accounting.
Advanced Accounting.
Inventory Management.
Advanced Inventory.
Procurement.
Fleet Management.
GPS Tracking.
Customer Visit Management.
Financial Statements.
Business Intelligence.
Manufacturing.
Advanced Reporting.
Multi-Currency.
Document Management.

Each feature must define:

Feature ID.
Name.
Description.
Dependencies.
Availability.
Tenant entitlement.
Activation status.
Configuration.
Version compatibility.
Subscription requirements.

Feature activation must be controlled by Platform Super Admin.

Tenant Super Admin can configure only the modules granted to their tenant.

Implement dependency validation.

For example, Manufacturing may depend on Inventory, Products, and Accounting.

Do not allow an invalid module configuration.

IMPORTANT:

Feature visibility is not security.

Every enabled module and its operations must also be validated by backend authorization.

## 11. SHARED BUSINESS LOGIC

All tenants must use a consistent application architecture.

Separate business data from platform-level configuration.

Maintain shared business logic for:

Authentication.
Authorization.
Sales.
Customers.
Suppliers.
Inventory.
Accounting.
Procurement.
Payments.
Fleet.
Notifications.
Reporting.
Audit trails.

Tenant-specific configuration must customize behavior without duplicating the entire application.

Where possible, implement reusable services and domain modules.

## 12. MOBILE WORKSPACE AND ROLE-BASED DESIGN

Preserve the two existing LifeDrop mobile design experiences:

Management Workspace For managers, supervisors, and authorized administrative users.

Field Operations Workspace For field sales representatives, drivers, and warehouse staff.

The workspace must be selected using actual user permissions and roles, not merely a hardcoded role name.

The same mobile application must support all tenants.

Tenant configuration may customize:

Branding.
Logo.
Theme.
Languages.
Available modules.
Navigation.
Role-specific dashboards.
Operational settings.

Preserve all existing mobile functionality.

## 13. SECURITY AND TENANT ISOLATION

Security must be designed into every layer.

Implement:

Tenant-bound authentication.
Tenant-aware authorization.
Server-side tenant validation.
Database isolation.
Secure API routing.
Secure session handling.
Token expiration and revocation.
Tenant-specific caching.
Audit logging.
Secure backup and restoration.
Protection against cross-tenant access.
Secure tenant switching.
Rate limiting.
Encryption in transit.
Appropriate encryption at rest.

Use OWASP security guidance and applicable SaaS security practices.

A user must never gain access to another tenant by modifying a tenant ID, URL, API parameter, or client-side configuration.

Test cross-tenant access explicitly.

## 14. DATA MIGRATION AND BACKWARD COMPATIBILITY

This requirement is mandatory.

The current LifeDrop database and business data are the primary source of truth.

Preserve:

Existing database records.
Existing field names.
Existing identifiers.
Existing business relationships.
Existing user accounts.
Existing permissions.
Existing API contracts where possible.
Existing workflows.
Existing application functionality.

Additional fields and tables may be created.

Database architecture may be improved when necessary.

However, never delete or rename existing fields without an explicitly approved compatibility and migration strategy.

Create:

Database backups.
Schema comparison.
Legacy field mapping.
Migration scripts.
Data validation.
Relationship validation.
Rollback procedures.
Regression testing.

All migrations must first be tested on a copy of production data.

## 15. ACCOUNTING AND INVENTORY EXTENSIBILITY

The platform must support different industries through configurable business modules.

Start with the existing LifeDrop accounting and inventory structures.

Preserve all existing fields and records.

Extend the system with optional capabilities where needed:

Configurable chart of accounts.
General ledger.
Double-entry accounting.
Cost centers.
Financial periods.
Multiple currencies.
Inventory valuation.
FIFO and weighted average where appropriate.
Batch and expiry management.
Stock ledger.
Warehouse transfers.
Stock adjustments.
Landed cost.
Approval workflows.
Financial reports.

Do not force every tenant to use every feature.

Module availability and business configuration must be controlled independently.

## 16. DYNAMIC CONFIGURATION MANAGEMENT

Create a central tenant configuration mechanism.

Support remote updates to:

API endpoint assignments.
Enabled modules.
Branding.
Theme.
Languages.
Role-specific workspaces.
Navigation configuration.
Feature flags.
Application configuration versions.

Implement:

Configuration versioning.
Secure retrieval.
Configuration caching.
Automatic refresh.
Graceful fallback.
Compatibility checks.
Audit history.

Configuration updates must not require application releases when they only modify already-supported capabilities.

## 17. TENANT PROVISIONING AND LIFECYCLE

Implement a complete tenant lifecycle:

Tenant registration.
Unique tenant code assignment.
Infrastructure assignment.
Database provisioning.
Initial company setup.
Initial Tenant Super Admin creation.
Feature assignment.
Configuration setup.
Domain mapping.
Health verification.
Tenant activation.
Ongoing monitoring.
Suspension and reactivation.
Backup and restoration.
Tenant migration or decommissioning.

Every stage must be logged and auditable.

Provisioning must be repeatable and safe.

## 18. TENANT MONITORING AND OPERATIONAL MANAGEMENT

The platform must provide centralized monitoring for:

Tenant availability.
API health.
Database health.
Storage usage.
Application errors.
Failed authentication.
Configuration errors.
Migration status.
Backup status.
Integration status.

Platform administrators must be able to identify which tenant is experiencing an issue without accessing unrelated customer data.

## 19. DOCUMENTATION STRUCTURE

Create the following documentation inside the existing docs directory:

docs/MultiTenant/

MULTI_TENANT_ARCHITECTURE.md
TENANT_REGISTRY_DESIGN.md
DYNAMIC_MOBILE_SERVER_DISCOVERY.md
WEB_TENANT_RESOLUTION.md
PLATFORM_SUPER_ADMIN.md
TENANT_SUPER_ADMIN.md
FEATURE_MANAGEMENT.md
TENANT_SECURITY.md
TENANT_PROVISIONING.md
DATABASE_ISOLATION.md
MIGRATION_AND_BACKWARD_COMPATIBILITY.md
DYNAMIC_CONFIGURATION.md
TENANT_MONITORING.md
DEPLOYMENT_ARCHITECTURE.md
API_CONTRACTS.md

Also update:

docs/CHANGELOG.md
docs/Architecture/
docs/Database/

Do not overwrite existing documentation without reviewing it.

## 20. ARCHITECTURE DIAGRAMS

Include Mermaid diagrams covering:

Complete platform architecture.
Tenant hierarchy.
Central tenant discovery.
Mobile application server routing.
Web tenant resolution.
Platform Super Admin workflows.
Tenant Super Admin workflows.
Feature activation and dependencies.
Tenant provisioning.
Authentication and authorization.
Data isolation.
Deployment architecture.

## 21. TESTING AND ACCEPTANCE CRITERIA

Define tests for:

Creating multiple tenants.
Creating multiple companies per tenant.
Creating branches and warehouses.
Tenant database isolation.
Tenant-specific login.
Dynamic mobile server discovery.
Changing a tenant API endpoint without a mobile update.
Enabling and disabling existing supported modules.
Tenant switching.
Cache isolation.
Role-based workspaces.
API authorization.
Configuration refresh.
Tenant suspension.
Backup and restoration.
Existing LifeDrop regression tests.
Data migration integrity.

The system must demonstrate that one tenant cannot access another tenant's records under any tested scenario.

## 22. IMPLEMENTATION ROADMAP

Divide the project into controlled implementation phases:

Phase 1: Existing system audit.

Phase 2: Database and tenant mapping.

Phase 3: Central tenant registry.

Phase 4: Multi-tenant backend architecture.

Phase 5: Database isolation and tenant provisioning.

Phase 6: Platform Super Admin.

Phase 7: Tenant Super Admin.

Phase 8: Feature Management.

Phase 9: Dynamic mobile server discovery.

Phase 10: Web tenant resolution.

Phase 11: Security and authorization.

Phase 12: Data migration and regression testing.

Phase 13: Production deployment.

For each phase, document:

Dependencies.
Required code changes.
Database changes.
API changes.
Risks.
Testing requirements.
Acceptance criteria.
Rollback strategy.

## 23. NON-NEGOTIABLE ARCHITECTURAL PRINCIPLES

These principles must remain true throughout development:

ONE shared web ERP application for all tenants.
ONE shared mobile application for all tenants.
Independent tenant data and security.
Support for multiple companies, branches, and warehouses per tenant.
Central Platform Super Admin.
Independent Tenant Super Admin.
Central tenant discovery and dynamic server routing.
Dynamic activation of already-supported modules without unnecessary app updates.
Existing LifeDrop data and functionality must be preserved.
The existing LifeDrop company remains the first tenant.
Tenant configuration must never replace backend authorization.
No destructive migration without backup, testing, and approval.
All important architectural changes must be documented.
Every tenant must be independently manageable.
The platform must remain extensible for new industries and customers.

## 24. EXECUTION RULES FOR CLAUDE

Before implementing any architectural change:

Read the complete existing project documentation.
Inspect the current frontend, backend, mobile application, and database.
Inspect the existing authentication architecture.
Inspect the existing deployment environment.
Identify all current integrations.
Identify the current LifeDrop data structures.
Compare the current architecture with this specification.
Produce a gap analysis.
Produce a detailed implementation plan.
Identify migration risks and backward compatibility requirements.

Do not immediately rewrite existing systems.

Do not remove completed functionality.

Do not delete existing database fields or records.

Do not replace working integrations without a verified migration plan.

Do not assume that a feature shown in a design already exists in the backend.

Clearly distinguish:

Existing functionality.
Required modifications.
New functionality.
Proposed architecture.
Unverified assumptions.

FIRST DELIVERABLE:

Create the complete Markdown specification and present:

Current architecture assessment.
Target architecture.
Gap analysis.
Database migration strategy.
Security architecture.
Dynamic mobile server discovery design.
Implementation roadmap.
Risk assessment.

WAIT FOR HUMAN APPROVAL BEFORE EXECUTING HIGH-RISK OR DESTRUCTIVE CHANGES.

The final objective is to transform LifeDrop into a professional, commercially deployable, multi-tenant ERP SaaS platform with one shared web application, one shared mobile application, independently managed customer environments, dynamic server discovery, configurable business modules, and complete preservation of existing business data and functionality.