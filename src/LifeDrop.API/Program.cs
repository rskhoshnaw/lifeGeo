using LifeDrop.API.Observability;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using LifeDrop.Application.Auth;
using LifeDrop.Application.Devices;
using LifeDrop.Application.Roles;
using LifeDrop.Domain.Common;
using LifeDrop.Infrastructure.Roles;
using LifeDrop.Infrastructure.Auth;
using LifeDrop.Infrastructure.Devices;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

namespace LifeDrop.API;

public class DatabaseSecurityState
{
    public bool IsInsecureDbRole { get; set; }
}

public partial class Program
{
    // The limiter runs before the sign-in is read, so a session is told apart by a short hash of its bearer token (nothing of it is kept or logged).
    internal static string UploadSessionKey(string authorization) =>
        authorization.Length == 0 ? "anonymous" : Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(authorization)), 0, 8);

    public static async Task Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        if (builder.Environment.IsDevelopment())
        {
            builder.Configuration.AddJsonFile(
                Path.Combine(builder.Environment.ContentRootPath, "appsettings.Development.local.json"),
                optional: true, reloadOnChange: false);
            builder.Configuration.AddEnvironmentVariables();
            if (args.Length > 0) builder.Configuration.AddCommandLine(args);
        }
        var connectionString = builder.Configuration.GetConnectionString("LifeDrop")
            ?? throw new InvalidOperationException("ConnectionStrings:LifeDrop is required.");
        var issuer = builder.Configuration["Jwt:Issuer"]
            ?? throw new InvalidOperationException("Jwt:Issuer is required.");
        var audience = builder.Configuration["Jwt:Audience"]
            ?? throw new InvalidOperationException("Jwt:Audience is required.");
        var signingKey = builder.Configuration["Jwt:SigningKey"]
            ?? throw new InvalidOperationException("Jwt:SigningKey is required.");
        if (Encoding.UTF8.GetByteCount(signingKey) < 32)
            throw new InvalidOperationException("Jwt:SigningKey must be at least 32 bytes.");

        builder.Services.AddSingleton(NpgsqlDataSource.Create(connectionString));
        builder.Services.AddSingleton<DatabaseSecurityState>();
        builder.Services.AddScoped<IRoleAssignmentStore, PostgresRoleAssignmentStore>();
        builder.Services.AddScoped<AssignRole>();
        builder.Services.AddScoped<ILoginStore, PostgresLoginStore>();
        builder.Services.AddScoped<Login>();
        builder.Services.AddScoped<ISessionStore>(services => new PostgresSessionStore(services.GetRequiredService<Npgsql.NpgsqlDataSource>(),
            TimeSpan.FromSeconds(Math.Clamp(builder.Configuration.GetValue("Auth:RefreshReplayGraceSeconds", 120), 0, 600))));
        builder.Services.AddScoped<IDeviceAccessStore, PostgresDeviceAccessStore>();
        
        // Customers
        builder.Services.AddScoped<LifeDrop.Application.Roles.IPermissionStore, LifeDrop.Infrastructure.Roles.PostgresPermissionStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerStore, LifeDrop.Infrastructure.Customers.PostgresCustomerStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CreateCustomer>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.GetCustomer>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ListCustomers>();
        
        // Visits
        builder.Services.AddScoped<LifeDrop.Application.Visits.IVisitStore, LifeDrop.Infrastructure.Visits.PostgresVisitStore>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.CreateVisit>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.ListAssignedVisits>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.MarkVisitEnRoute>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.MarkVisitArrived>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.MarkVisitFailed>();
        builder.Services.AddScoped<LifeDrop.Application.Regions.IRegionTeamStore, LifeDrop.Infrastructure.Regions.PostgresRegionTeamStore>();
        builder.Services.AddScoped<LifeDrop.Application.Regions.RegionTeamService>();
        builder.Services.AddScoped<LifeDrop.Application.Places.IPlaceStore, LifeDrop.Infrastructure.Places.PostgresPlaceStore>();
        builder.Services.AddScoped<LifeDrop.Application.Places.PlaceService>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.IProductStore, LifeDrop.Infrastructure.Catalog.PostgresProductStore>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.IPriceVisibilityStore, LifeDrop.Infrastructure.Catalog.PostgresPriceVisibilityStore>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.PriceVisibility>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.CatalogService>();
        builder.Services.AddScoped<LifeDrop.Application.Orders.IOrderStore, LifeDrop.Infrastructure.Orders.PostgresOrderStore>();
        builder.Services.AddScoped<LifeDrop.Application.Orders.OrderService>();
        builder.Services.AddScoped<LifeDrop.Application.Orders.IWholesalerStore, LifeDrop.Infrastructure.Orders.PostgresWholesalerStore>();
        builder.Services.AddScoped<LifeDrop.Application.Orders.WholesalerOrders>();
        builder.Services.AddScoped<LifeDrop.Application.Marketing.IMarketingStore, LifeDrop.Infrastructure.Marketing.PostgresMarketingStore>();
        builder.Services.AddScoped<LifeDrop.Application.Marketing.MarketingService>();
        // WhatsApp Business API for marketing (docs/WHATSAPP-API.md): off by default; WhatsApp:Enabled=true plus WhatsApp:PhoneNumberId and WhatsApp:AccessToken turn it on.
        builder.Services.AddSingleton<LifeDrop.Application.Marketing.IWhatsAppCloud>(_ => new LifeDrop.Infrastructure.Marketing.WhatsAppCloud(new HttpClient { Timeout = TimeSpan.FromSeconds(20) },
            builder.Configuration.GetValue("WhatsApp:Enabled", false), builder.Configuration["WhatsApp:PhoneNumberId"], builder.Configuration["WhatsApp:AccessToken"], builder.Configuration["WhatsApp:GraphVersion"]));
        builder.Services.AddScoped<LifeDrop.Application.Marketing.IWhatsAppStore, LifeDrop.Infrastructure.Marketing.PostgresWhatsAppStore>();
        builder.Services.AddHostedService<LifeDrop.API.WhatsAppService>();
        builder.Services.AddScoped<LifeDrop.Application.Payments.IPaymentStore, LifeDrop.Infrastructure.Payments.PostgresPaymentStore>();
        builder.Services.AddScoped<LifeDrop.Application.Payments.PaymentService>();
        builder.Services.AddScoped<LifeDrop.Application.Returns.IReturnStore, LifeDrop.Infrastructure.Returns.PostgresReturnStore>();
        builder.Services.AddScoped<LifeDrop.Application.Returns.ReturnService>();
        builder.Services.AddScoped<LifeDrop.Application.Transfers.ITransferStore, LifeDrop.Infrastructure.Transfers.PostgresTransferStore>();
        builder.Services.AddScoped<LifeDrop.Application.Transfers.TransferService>();
        builder.Services.AddScoped<LifeDrop.Application.Samples.ISampleStore, LifeDrop.Infrastructure.Samples.PostgresSampleStore>();
        builder.Services.AddScoped<LifeDrop.Application.Samples.SampleService>();
        builder.Services.AddScoped<LifeDrop.Application.FollowUps.IFollowUpStore, LifeDrop.Infrastructure.FollowUps.PostgresFollowUpStore>();
        builder.Services.AddScoped<LifeDrop.Application.FollowUps.FollowUpService>();
        builder.Services.AddScoped<LifeDrop.Application.Alerts.IAlertStore, LifeDrop.Infrastructure.Alerts.PostgresAlertStore>();
        builder.Services.AddScoped<LifeDrop.Application.Alerts.AlertService>();
        builder.Services.AddHostedService<LifeDrop.API.AlertScanService>();
        builder.Services.AddScoped<LifeDrop.Application.Notifications.INotificationStore, LifeDrop.Infrastructure.Notifications.PostgresNotificationStore>();
        builder.Services.AddScoped<LifeDrop.Application.Notifications.NotificationService>();
        builder.Services.AddScoped<LifeDrop.Application.Notifications.IBroadcastStore, LifeDrop.Infrastructure.Notifications.PostgresBroadcastStore>();
        builder.Services.AddScoped<LifeDrop.Application.Notifications.BroadcastService>();
        builder.Services.AddScoped<LifeDrop.Application.Platform.IPlatformStore, LifeDrop.Infrastructure.Platform.PostgresPlatformStore>();
        builder.Services.AddScoped<LifeDrop.Application.Platform.PlatformService>();
        builder.Services.AddScoped<LifeDrop.Application.Platform.IWordingStore, LifeDrop.Infrastructure.Platform.PostgresWordingStore>();
        builder.Services.AddScoped<LifeDrop.Application.Platform.CompanyWording>();
        builder.Services.AddScoped<LifeDrop.Application.Push.IPushStore, LifeDrop.Infrastructure.Push.PostgresPushStore>();
        builder.Services.AddScoped<LifeDrop.Application.Push.PushTokenService>();
        builder.Services.AddScoped<LifeDrop.Application.Push.PushDispatcher>();
        // Firebase (free) key: Push:Fcm:ServiceAccountJson (the JSON text) or Push:Fcm:ServiceAccountFile (a path). Not set = no push (docs/PUSH.md).
        builder.Services.AddSingleton<LifeDrop.Application.Push.IPushSender>(_ =>
        {
            var json = builder.Configuration["Push:Fcm:ServiceAccountJson"];
            var file = builder.Configuration["Push:Fcm:ServiceAccountFile"];
            if (string.IsNullOrWhiteSpace(json) && !string.IsNullOrWhiteSpace(file) && File.Exists(file)) json = File.ReadAllText(file);
            return new LifeDrop.Infrastructure.Push.FcmPushSender(new HttpClient { Timeout = TimeSpan.FromSeconds(15) }, json);
        });
        builder.Services.AddHostedService<LifeDrop.API.PushDispatchService>();
        // Message channels (step 3.4, D17): off by default. Channels:Enabled=true plus Channels:Telegram:BotToken (and :BotUsername) turn Telegram on (docs/CHANNELS.md).
        builder.Services.AddScoped<LifeDrop.Application.Channels.IChannelStore, LifeDrop.Infrastructure.Channels.PostgresChannelStore>();
        builder.Services.AddScoped<LifeDrop.Application.Channels.ChannelLinkService>();
        builder.Services.AddScoped<LifeDrop.Application.Channels.ChannelDispatcher>();
        builder.Services.AddSingleton<LifeDrop.Application.Channels.IChannelTexts>(_ => new LifeDrop.Infrastructure.Channels.ChannelTexts(builder.Configuration["Channels:Language"]));
        builder.Services.AddSingleton<LifeDrop.Application.Channels.ITelegramBot>(_ => new LifeDrop.Infrastructure.Channels.TelegramBot(new HttpClient { Timeout = TimeSpan.FromSeconds(15) },
            builder.Configuration.GetValue("Channels:Enabled", false), builder.Configuration["Channels:Telegram:BotToken"], builder.Configuration["Channels:Telegram:BotUsername"]));
        builder.Services.AddHostedService<LifeDrop.API.ChannelService>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerProfileService>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerEditService>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerPriorityStore, LifeDrop.Infrastructure.Customers.PostgresCustomerPriorityStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerPriorityService>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerOwnerStore, LifeDrop.Infrastructure.Customers.PostgresCustomerOwnerStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerOwnerService>();
        builder.Services.AddScoped<KillUserSessions>();
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<LifeDrop.API.Observability.RequestMetrics>();
        builder.Services.AddSingleton<LifeDrop.API.Observability.JobHealth>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.CreateUnplannedVisit>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.ManageVisit>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.PlanVisits>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.IPlanGenerationStore, LifeDrop.Infrastructure.Visits.PostgresPlanGenerationStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.IDoctorImportStore, LifeDrop.Infrastructure.Customers.PostgresDoctorImportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.DoctorImport>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.ILegacyLedgerStore, LifeDrop.Infrastructure.Accounting.PostgresLegacyLedgerStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.LegacyLedgerImport>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.LegacyReconcile>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.PlanGenerator>();
        builder.Services.AddScoped<LifeDrop.Application.ClientErrors.IClientErrorStore, LifeDrop.Infrastructure.ClientErrors.PostgresClientErrorStore>();
        builder.Services.AddScoped<LifeDrop.Application.ClientErrors.ClientErrorReports>();
        builder.Services.AddScoped<LifeDrop.Application.ClientErrors.ClientErrorRetention>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.IPlanTemplateStore, LifeDrop.Infrastructure.Visits.PostgresPlanTemplateStore>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.PlanTemplates>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerVisitWindows>();
        builder.Services.AddScoped<LifeDrop.Application.Targets.ITargetStore, LifeDrop.Infrastructure.Targets.PostgresTargetStore>();
        builder.Services.AddScoped<LifeDrop.Application.Targets.SalesTargets>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IAccountingFoundationStore, LifeDrop.Infrastructure.Accounting.PostgresAccountingFoundationStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.AccountingFoundation>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IGeneralLedgerStore, LifeDrop.Infrastructure.Accounting.PostgresGeneralLedgerStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.GeneralLedger>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.ILedgerReportStore, LifeDrop.Infrastructure.Accounting.PostgresLedgerReportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.LedgerReports>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.ITreasuryStore, LifeDrop.Infrastructure.Accounting.PostgresTreasuryStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Treasury>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IPurchasingStore, LifeDrop.Infrastructure.Accounting.PostgresPurchasingStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Purchasing>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IProductCostStore, LifeDrop.Infrastructure.Accounting.PostgresProductCostStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.ProductCosts>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IOpeningStore, LifeDrop.Infrastructure.Accounting.PostgresOpeningStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Opening>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IExpenseStore, LifeDrop.Infrastructure.Accounting.PostgresExpenseStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Expenses>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IApprovalStore, LifeDrop.Infrastructure.Accounting.PostgresApprovalStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Approvals>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IWorkApprovalStore, LifeDrop.Infrastructure.Accounting.PostgresWorkApprovalStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.WorkApprovals>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IChequeStore, LifeDrop.Infrastructure.Accounting.PostgresChequeStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Cheques>();
        builder.Services.AddScoped<LifeDrop.Application.Documents.IDocumentPaperStore, LifeDrop.Infrastructure.Documents.PostgresDocumentPaperStore>();
        builder.Services.AddScoped<LifeDrop.Application.Documents.DocumentPapers>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerFiguresStore, LifeDrop.Infrastructure.Customers.PostgresCustomerFiguresStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerFigures>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.IProductImportStore, LifeDrop.Infrastructure.Catalog.PostgresProductImportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Catalog.ProductImport>();
        builder.Services.AddScoped<LifeDrop.Application.Personal.IPersonalStore, LifeDrop.Infrastructure.Personal.PostgresPersonalStore>();
        builder.Services.AddScoped<LifeDrop.Application.Personal.PersonalDesk>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.ISalesDetailStore, LifeDrop.Infrastructure.Reports.PostgresSalesDetailStore>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.SalesDetail>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.ICustomerCreditStore, LifeDrop.Infrastructure.Accounting.PostgresCustomerCreditStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.CustomerCredit>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IStatementStore, LifeDrop.Infrastructure.Accounting.PostgresStatementStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Statements>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IBusinessReportStore, LifeDrop.Infrastructure.Accounting.PostgresBusinessReportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.BusinessReports>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.IPayablesStore, LifeDrop.Infrastructure.Accounting.PostgresPayablesStore>();
        builder.Services.AddScoped<LifeDrop.Application.Accounting.Payables>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerHistoryStore, LifeDrop.Infrastructure.Customers.PostgresCustomerHistoryStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerHistory>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerInsightsStore, LifeDrop.Infrastructure.Customers.PostgresCustomerInsightsStore>();   // step 5.88/5.89
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerInsights>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.IStockShortageStore, LifeDrop.Infrastructure.Customers.PostgresStockShortageStore>();   // step 5.94
        builder.Services.AddScoped<LifeDrop.Application.Customers.StockShortages>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.VisitPlanBoard>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.VisitReports>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.IVisitDetailsStore, LifeDrop.Infrastructure.Visits.PostgresVisitDetailsStore>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.VisitReportDetails>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.VisitCheckpoint>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.RecordQuickVisit>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.ICustomerApprovalStore, LifeDrop.Infrastructure.Customers.PostgresCustomerApprovalStore>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerApprovals>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.IOfflineReviewStore, LifeDrop.Infrastructure.Visits.PostgresOfflineReviewStore>();
        builder.Services.AddScoped<LifeDrop.Application.Visits.OfflineReviews>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.IShiftStore, LifeDrop.Infrastructure.Tracking.PostgresShiftStore>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.ShiftTracking>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.ILiveMapStore, LifeDrop.Infrastructure.Tracking.PostgresLiveMapStore>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.LiveMap>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.IRouteHistoryStore, LifeDrop.Infrastructure.Tracking.PostgresRouteHistoryStore>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.RouteHistory>();
        builder.Services.AddScoped<LifeDrop.Application.Tracking.TrackingRetention>();
        if (builder.Configuration.GetValue<int?>("Tracking:RetentionDays") is { } retentionDays) LifeDrop.Application.Tracking.RouteHistory.UseRetentionDays(retentionDays);
        builder.Services.AddScoped<LifeDrop.Application.Tracking.CustomerMap>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.IReportStore, LifeDrop.Infrastructure.Reports.PostgresReportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.KpiReport>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.KpiCompare>();
        builder.Services.AddScoped<LifeDrop.Application.Feedback.IFeedbackStore, LifeDrop.Infrastructure.Feedback.PostgresFeedbackStore>();
        builder.Services.AddScoped<LifeDrop.Application.Feedback.FeedbackService>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.ISavedReportStore, LifeDrop.Infrastructure.Reports.PostgresSavedReportStore>();
        builder.Services.AddScoped<LifeDrop.Application.Reports.SavedReportService>();
        builder.Services.AddScoped<LifeDrop.Application.Forms.IFormFieldStore, LifeDrop.Infrastructure.Forms.PostgresFormFieldStore>();
        builder.Services.AddScoped<LifeDrop.Application.Forms.FormFieldService>();
        builder.Services.AddHostedService<LifeDrop.API.ReportScheduleService>();
        builder.Services.AddScoped<LifeDrop.Application.Customers.CustomerLocationService>();
        builder.Services.AddScoped<LifeDrop.Application.Audit.IAuditLogStore, LifeDrop.Infrastructure.Audit.PostgresAuditLogStore>();
        builder.Services.AddScoped<LifeDrop.Application.Audit.SearchAuditLogs>();
        builder.Services.AddScoped<LifeDrop.Application.Users.IUserDirectoryStore, LifeDrop.Infrastructure.Users.PostgresUserDirectoryStore>();
        builder.Services.AddScoped<LifeDrop.Application.Users.UserDirectory>();
        builder.Services.AddScoped<LifeDrop.Application.Users.IUserCreationStore, LifeDrop.Infrastructure.Users.PostgresUserCreationStore>();
        builder.Services.AddScoped<LifeDrop.Application.Users.CreateStaffUser>();
        builder.Services.AddScoped<LifeDrop.Application.Users.IUserAccountStore, LifeDrop.Infrastructure.Users.PostgresUserAccountStore>();
        builder.Services.AddScoped<LifeDrop.Application.Users.ManageUsers>();
        builder.Services.AddScoped<LifeDrop.Application.Roles.IRoleDefinitionStore, LifeDrop.Infrastructure.Roles.PostgresRoleDefinitionStore>();
        builder.Services.AddScoped<LifeDrop.Application.Roles.RoleManagement>();

        // Web panel (plan step 1.16): browsers may call the API only from the origins listed in Cors:AllowedOrigins
        // (none by default). Tokens travel in the Authorization header, so no cookies or credentials are allowed.
        var panelOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
            policy.WithOrigins(panelOrigins).WithHeaders("Authorization", "Content-Type", "Idempotency-Key")
                .WithMethods("GET", "POST", "PUT", "DELETE")));

        // Behind the reverse proxy (Caddy, docs/DEPLOY.md) the caller's address and https come from X-Forwarded-*. Off unless ForwardedHeaders:Enabled is true, because it is
        // only safe when the API port is reachable through the proxy alone (the compose file does not publish it); otherwise anybody could fake their address.
        if (builder.Configuration.GetValue("ForwardedHeaders:Enabled", false))
            builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(options =>
            {
                options.ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedFor | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto;
                options.KnownIPNetworks.Clear();
                options.KnownProxies.Clear();
                options.ForwardLimit = 1;
            });
        var permitPerMinute = Math.Clamp(builder.Configuration.GetValue("RateLimit:PerMinute", 100), 20, 10_000);
        // Picture uploads (feedback, returns, product photos) have their own, smaller limit per signed-in session (plan step 5.58): the pictures are the heaviest requests and one stuck phone
        // retrying them must not fill the disk or the line of the whole office (the global limit counts per address, and an office shares one).
        var uploadsPerMinute = Math.Clamp(builder.Configuration.GetValue("RateLimit:UploadsPerMinute", 30), 3, 1_000);
        builder.Services.AddRateLimiter(options =>
        {
            options.GlobalLimiter = System.Threading.RateLimiting.PartitionedRateLimiter.Create<HttpContext, string>(context =>
                System.Threading.RateLimiting.RateLimitPartition.GetFixedWindowLimiter(
                    partitionKey: context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                    factory: _ => new System.Threading.RateLimiting.FixedWindowRateLimiterOptions
                    {
                        PermitLimit = permitPerMinute,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0
                    }));
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("upload", context => RateLimitPartition.GetFixedWindowLimiter(
                (context.Connection.RemoteIpAddress?.ToString() ?? "unknown") + ":" + UploadSessionKey(context.Request.Headers.Authorization.ToString()),
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = uploadsPerMinute,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0
                }));
            options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
                context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = 20,
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0
                }));
        });
        builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.Events = new JwtBearerEvents
                {
                    OnTokenValidated = async context =>
                    {
                        var subject = context.Principal?.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
                        var tenant = context.Principal?.FindFirst("tenant_id")?.Value;
                        var family = context.Principal?.FindFirst("session_family")?.Value;
                        var device = context.Principal?.FindFirst("device_id")?.Value;
                        if (!Guid.TryParse(subject, out var userId) ||
                            !Guid.TryParse(tenant, out var tenantId) ||
                            !Guid.TryParse(family, out var familyId) ||
                            (device is not null && !Guid.TryParse(device, out _)))
                        {
                            context.Fail("Session claims are invalid.");
                            return;
                        }
                        var identity = new SessionIdentity(new TenantId(tenantId),
                            new UserId(userId), familyId,
                            device is null ? null : Guid.Parse(device));
                        var store = context.HttpContext.RequestServices.GetRequiredService<ISessionStore>();
                        if (!await store.IsAccessActiveAsync(identity,
                            context.HttpContext.RequestAborted))
                            context.Fail("Session is inactive.");
                    }
                };
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
                    ValidateIssuer = true,
                    ValidIssuer = issuer,
                    ValidateAudience = true,
                    ValidAudience = audience,
                    ValidateLifetime = true,
                    ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
                    RequireExpirationTime = true,
                    ClockSkew = TimeSpan.FromMinutes(1)
                };
            });
        builder.Services.AddAuthorization();
        builder.Services.AddOpenApi();
        builder.Services.AddProblemDetails(options => options.CustomizeProblemDetails = ApiErrors.Customize);
        // Malformed route/query/body values must be 400 in every environment, never an exception (500).
        builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(options => options.ThrowOnBadRequest = false);

        var app = builder.Build();
        (string AccessToken, DateTime ExpiresAt) CreateAccessToken(SessionIdentity identity)
        {
            var expiresAt = DateTime.UtcNow.AddMinutes(15);
            var claims = new List<Claim>
            {
                new(JwtRegisteredClaimNames.Sub, identity.UserId.ToString()),
                new("tenant_id", identity.TenantId.ToString()),
                new("session_family", identity.FamilyId.ToString()),
                new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString())
            };
            if (identity.DeviceId.HasValue)
                claims.Add(new Claim("device_id", identity.DeviceId.Value.ToString()));
            var token = new JwtSecurityToken(issuer, audience, claims,
                notBefore: DateTime.UtcNow, expires: expiresAt,
                signingCredentials: new SigningCredentials(
                    new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
                    SecurityAlgorithms.HmacSha256));
            return (new JwtSecurityTokenHandler().WriteToken(token), expiresAt);
        }
        static SessionIdentity? ReadSessionIdentity(HttpContext context)
        {
            var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;
            var family = context.User.FindFirst("session_family")?.Value;
            var device = context.User.FindFirst("device_id")?.Value;
            if (!Guid.TryParse(subject, out var userId) ||
                !Guid.TryParse(tenant, out var tenantId) ||
                !Guid.TryParse(family, out var familyId) ||
                (device is not null && !Guid.TryParse(device, out _)))
                return null;
            return new SessionIdentity(new TenantId(tenantId), new UserId(userId),
                familyId, device is null ? null : Guid.Parse(device));
        }
        if (app.Configuration.GetValue("ForwardedHeaders:Enabled", false)) app.UseForwardedHeaders();
        app.UseRequestObservability();
        app.UseExceptionHandler();
        app.UseStatusCodePages();
        if (app.Environment.IsDevelopment()) app.MapOpenApi();
        if (!app.Environment.IsDevelopment()) app.UseHttpsRedirection();
        app.UseCors();
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();

        app.MapObservabilityEndpoints();
        app.MapCompanyConfigEndpoints();

        app.MapGet("/", () => Results.Ok(new
        {
            Service = "LifeDrop API",
            Status = "running",
            OpenApi = "/openapi/v1.json"
        }))
            .WithName("GetServiceStatus").WithTags("Status").Produces(200).ProducesProblem(429);

        app.MapPost("/auth/login", async (LoginRequest request, Login login,
            IDeviceAccessStore devices, ISessionStore sessions, HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!app.Environment.IsDevelopment() && !context.Request.IsHttps)
                return Results.BadRequest();
            LoginIdentity? identity;
            try { identity = await login.ExecuteAsync(request, cancellationToken); }
            catch (ArgumentException) { return Results.BadRequest(); }
            catch (CompanySuspendedException) { return ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.CompanySuspended); }
            catch (AccountLockedException) { return ApiErrors.Problem(StatusCodes.Status429TooManyRequests, ApiErrors.AccountLocked); }
            if (identity is null) return Results.Unauthorized();
            Guid? deviceId = null;
            if (identity.RequiresDeviceBinding || request.DeviceId.HasValue)
            {
                if (!request.DeviceId.HasValue || request.DeviceId == Guid.Empty ||
                    string.IsNullOrWhiteSpace(request.DeviceSecret) ||
                    !await devices.IsApprovedAsync(identity.TenantId, identity.UserId,
                        request.DeviceId.Value, request.DeviceSecret, cancellationToken))
                {
                    await devices.RecordDeniedAsync(identity.TenantId, identity.UserId,
                        cancellationToken);
                    if (request.DeviceId is { } sent && sent != Guid.Empty && !await devices.ExistsAsync(identity.TenantId, identity.UserId, sent, cancellationToken))
                        return ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.DeviceUnknown);
                    return ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.DeviceNotApproved);
                }
                deviceId = request.DeviceId;
            }
            var session = await sessions.IssueAsync(identity, deviceId, cancellationToken);
            var (accessToken, expiresAt) = CreateAccessToken(session.Identity);
            return Results.Ok(new TokenResponse(accessToken, session.RefreshToken, "Bearer",
                expiresAt, session.RefreshExpiresAt));
        }).RequireRateLimiting("login")
            .WithName("Login").WithTags("Auth").Produces<TokenResponse>(200).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);

        app.MapPost("/auth/refresh", async (RefreshRequest request, ISessionStore sessions,
            HttpContext context, CancellationToken cancellationToken) =>
        {
            if (!app.Environment.IsDevelopment() && !context.Request.IsHttps)
                return Results.BadRequest();
            SessionTokens? rotated;
            try { rotated = await sessions.RotateAsync(request, cancellationToken); }
            catch (CompanySuspendedException) { return ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.CompanySuspended); }
            catch (AccountLockedException) { return ApiErrors.Problem(StatusCodes.Status429TooManyRequests, ApiErrors.AccountLocked); }
            if (rotated is null) return Results.Unauthorized();
            var (accessToken, expiresAt) = CreateAccessToken(rotated.Identity);
            return Results.Ok(new TokenResponse(accessToken, rotated.RefreshToken, "Bearer",
                expiresAt, rotated.RefreshExpiresAt));
        }).RequireRateLimiting("login")
            .WithName("RefreshSession").WithTags("Auth").Produces<TokenResponse>(200).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);

        app.MapPost("/auth/logout", async (HttpContext context, ISessionStore sessions,
            CancellationToken cancellationToken) =>
        {
            var identity = ReadSessionIdentity(context);
            if (identity is null) return Results.Forbid();
            await sessions.RevokeFamilyAsync(identity, cancellationToken);
            return Results.NoContent();
        }).RequireAuthorization()
            .WithName("Logout").WithTags("Auth").Produces(204).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429);

        app.MapPost("/auth/devices/register", async (RegisterDeviceRequest request,
            Login login, IDeviceAccessStore devices, HttpContext context,
            CancellationToken cancellationToken) =>
        {
            if (!app.Environment.IsDevelopment() && !context.Request.IsHttps)
                return Results.BadRequest();
            if (string.IsNullOrWhiteSpace(request.DeviceLabel) || request.DeviceLabel.Length > 100 ||
                (request.Platform != "android" && request.Platform != "ios") ||
                string.IsNullOrWhiteSpace(request.InstallId) || request.InstallId.Length > 200 ||
                string.IsNullOrWhiteSpace(request.AppVersion) || request.AppVersion.Length > 50)
                return Results.BadRequest();
            LoginIdentity? identity;
            try
            {
                identity = await login.ExecuteAsync(new LoginRequest(request.TenantCode,
                    request.Email, request.Password), cancellationToken);
            }
            catch (ArgumentException) { return Results.BadRequest(); }
            catch (CompanySuspendedException) { return ApiErrors.Problem(StatusCodes.Status403Forbidden, ApiErrors.CompanySuspended); }
            catch (AccountLockedException) { return ApiErrors.Problem(StatusCodes.Status429TooManyRequests, ApiErrors.AccountLocked); }
            if (identity is null) return Results.Unauthorized();
            var device = await devices.RegisterAsync(identity.TenantId, identity.UserId,
                request, cancellationToken);
            if (device is not null) return Results.Ok(device);
            // Not a bare conflict: the phone is told what is really the matter (plan step 5.62).
            return await devices.WhyNotRegisteredAsync(identity.TenantId, identity.UserId, request.InstallId, cancellationToken) switch
            {
                RegistrationBlock.Pending => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.DevicePending),
                RegistrationBlock.Approved => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.DeviceAlreadyApproved),
                RegistrationBlock.Blocked => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.DeviceBlocked),
                RegistrationBlock.AccountInactive => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.AccountInactive),
                _ => Results.Conflict()
            };
        }).RequireRateLimiting("login")
            .WithName("RegisterDevice").WithTags("Devices").Produces<LifeDrop.Application.Devices.RegisteredDevice>(200).ProducesProblem(400).ProducesProblem(401).ProducesProblem(409).ProducesProblem(429);

        app.MapPost("/devices/{deviceId:guid}/approve", async (Guid deviceId,
            HttpContext context, IDeviceAccessStore devices,
            CancellationToken cancellationToken) =>
        {
            var identity = ReadSessionIdentity(context);
            if (identity is null) return Results.Forbid();
            var result = await devices.ApproveAsync(identity.TenantId, identity.UserId,
                deviceId, cancellationToken);
            return result switch
            {
                DeviceChangeResult.Changed => Results.NoContent(),
                DeviceChangeResult.Forbidden => Results.Forbid(),
                _ => Results.NotFound()
            };
        }).RequireAuthorization()
            .WithName("ApproveDevice").WithTags("Devices").Produces(204).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429);

        app.MapPost("/devices/{deviceId:guid}/block", async (Guid deviceId,
            HttpContext context, IDeviceAccessStore devices,
            CancellationToken cancellationToken) =>
        {
            var identity = ReadSessionIdentity(context);
            if (identity is null) return Results.Forbid();
            var result = await devices.BlockAsync(identity.TenantId, identity.UserId,
                deviceId, cancellationToken);
            return result switch
            {
                DeviceChangeResult.Changed => Results.NoContent(),
                DeviceChangeResult.Forbidden => Results.Forbid(),
                _ => Results.NotFound()
            };
        }).RequireAuthorization()
            .WithName("BlockDevice").WithTags("Devices").Produces(204).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429);

        app.MapPut("/devices/{deviceId:guid}/label", async (Guid deviceId, LifeDrop.Application.Devices.SetDeviceLabelRequest request,
            HttpContext context, IDeviceAccessStore devices, CancellationToken cancellationToken) =>
        {
            var identity = ReadSessionIdentity(context);
            if (identity is null) return Results.Forbid();
            var label = string.IsNullOrWhiteSpace(request.Label) ? null : request.Label.Trim();
            if (label?.Length > 80) return ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData);
            var result = await devices.SetLabelAsync(identity.TenantId, identity.UserId, deviceId, label, cancellationToken);
            return result switch
            {
                DeviceChangeResult.Changed => Results.NoContent(),
                DeviceChangeResult.Forbidden => Results.Forbid(),
                _ => Results.NotFound()
            };
        }).RequireAuthorization()
            .WithName("SetDeviceLabel").WithTags("Devices").Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429);

        app.MapDelete("/devices/{deviceId:guid}", async (Guid deviceId,
            HttpContext context, IDeviceAccessStore devices, CancellationToken cancellationToken) =>
        {
            var identity = ReadSessionIdentity(context);
            if (identity is null) return Results.Forbid();
            var result = await devices.DeleteAsync(identity.TenantId, identity.UserId, deviceId, cancellationToken);
            return result switch
            {
                DeviceChangeResult.Changed => Results.NoContent(),
                DeviceChangeResult.Forbidden => Results.Forbid(),
                _ => Results.NotFound()
            };
        }).RequireAuthorization()
            .WithName("DeleteDevice").WithTags("Devices").Produces(204).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429);

        app.MapPost("/users/{userId:guid}/roles/{roleId:guid}", async (
            Guid userId, Guid roleId, HttpContext context, AssignRole assignRole,
            CancellationToken cancellationToken) =>
        {
            var subject = context.User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;
            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();
            if (userId == Guid.Empty || roleId == Guid.Empty)
                return Results.BadRequest();

            var result = await assignRole.ExecuteAsync(
                new RoleAssignmentActor(new TenantId(tenantId), new UserId(actorId)),
                new UserId(userId), new RoleId(roleId), cancellationToken);
            return result switch
            {
                AssignRoleResult.Assigned => Results.NoContent(),
                AssignRoleResult.AlreadyAssigned => Results.Conflict(),
                AssignRoleResult.Forbidden => Results.Forbid(),
                AssignRoleResult.UserNotFound or AssignRoleResult.RoleNotFound => Results.NotFound(),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };
        }).RequireAuthorization()
            .WithName("AssignUserRole").WithTags("Users").Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429);

        app.MapPost("/customers", async (
            LifeDrop.Application.Customers.CreateCustomerRequest request, 
            HttpContext context, 
            LifeDrop.Application.Customers.CreateCustomer createCustomer,
            LifeDrop.Application.Roles.IPermissionStore permissionStore,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            if (!await permissionStore.HasPermissionAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), "customers.write", cancellationToken))
                return Results.Forbid();

            var result = await createCustomer.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), request, cancellationToken);
            return result.Result switch
            {
                LifeDrop.Application.Customers.CreateCustomerResult.Created => Results.Created($"/customers/{result.Id.Value}", result.Id.Value),
                LifeDrop.Application.Customers.CreateCustomerResult.DuplicateCode => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.DuplicateCode),
                LifeDrop.Application.Customers.CreateCustomerResult.RegionNotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.RegionNotFound),
                LifeDrop.Application.Customers.CreateCustomerResult.Forbidden => Results.Forbid(),
                LifeDrop.Application.Customers.CreateCustomerResult.InvalidData => Results.BadRequest(),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };}).RequireAuthorization()
            .WithName("CreateCustomer").WithTags("Customers").Produces<Guid>(201).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/visits", async (
            LifeDrop.Application.Visits.CreateVisitRequest request, 
            HttpContext context, 
            LifeDrop.Application.Visits.CreateVisit createVisit,
            LifeDrop.Application.Roles.IPermissionStore permissionStore,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var result = await createVisit.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), request, cancellationToken);
            return result.Result switch
            {
                LifeDrop.Application.Visits.CreateVisitResult.Created => Results.Created($"/visits/{result.VisitId}", new CreatedResponse(result.VisitId!.Value)),
                LifeDrop.Application.Visits.CreateVisitResult.Forbidden => Results.Forbid(),
                LifeDrop.Application.Visits.CreateVisitResult.UserNotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.UserNotFound),
                LifeDrop.Application.Visits.CreateVisitResult.CustomerNotFound => ApiErrors.Problem(StatusCodes.Status404NotFound, ApiErrors.CustomerNotFound),
                LifeDrop.Application.Visits.CreateVisitResult.CustomerNotApproved => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.CustomerNotApproved),
                LifeDrop.Application.Visits.CreateVisitResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };}).RequireAuthorization()
            .WithName("CreateVisit").WithTags("Visits").Produces<CreatedResponse>(201).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/visits", async (
            DateOnly? scheduleDate,
            HttpContext context, 
            LifeDrop.Application.Visits.ListAssignedVisits listVisits,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            // Employee only sees their own visit schedule - no special permission required since they just query by their own actorId
            var result = await listVisits.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), scheduleDate, cancellationToken);
            return result is null ? Results.BadRequest() : Results.Ok(result);
        }).RequireAuthorization()
            .WithName("ListAssignedVisits").WithTags("Visits").Produces<List<LifeDrop.Application.Visits.VisitDto>>(200).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/visits/{visitId:guid}/en-route", async (
            Guid visitId,
            HttpContext context, 
            LifeDrop.Application.Visits.MarkVisitEnRoute markEnRoute,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var result = await markEnRoute.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), visitId, cancellationToken);
            return result switch
            {
                LifeDrop.Application.Visits.MarkVisitResult.Success => Results.NoContent(),
                LifeDrop.Application.Visits.MarkVisitResult.NotFound => Results.NotFound(),
                LifeDrop.Application.Visits.MarkVisitResult.Forbidden => Results.Forbid(),
                LifeDrop.Application.Visits.MarkVisitResult.InvalidState => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidState),
                LifeDrop.Application.Visits.MarkVisitResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ConcurrencyConflict),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };
        }).RequireAuthorization()
            .WithName("MarkVisitEnRoute").WithTags("Visits").Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/visits/{visitId:guid}/arrive", async (
            Guid visitId,
            HttpContext context, 
            LifeDrop.Application.Visits.MarkVisitArrived markArrived,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var result = await markArrived.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), visitId, cancellationToken);
            return result switch
            {
                LifeDrop.Application.Visits.MarkVisitResult.Success => Results.NoContent(),
                LifeDrop.Application.Visits.MarkVisitResult.NotFound => Results.NotFound(),
                LifeDrop.Application.Visits.MarkVisitResult.Forbidden => Results.Forbid(),
                LifeDrop.Application.Visits.MarkVisitResult.InvalidState => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidState),
                LifeDrop.Application.Visits.MarkVisitResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ConcurrencyConflict),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };
        }).RequireAuthorization()
            .WithName("MarkVisitArrived").WithTags("Visits").Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapPost("/visits/{visitId:guid}/fail", async (
            Guid visitId,
            [Microsoft.AspNetCore.Mvc.FromBody] FailVisitRequest request,
            HttpContext context, 
            LifeDrop.Application.Visits.MarkVisitFailed markFailed,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var result = await markFailed.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), visitId, request.Reason, cancellationToken);
            return result switch
            {
                LifeDrop.Application.Visits.MarkVisitResult.Success => Results.NoContent(),
                LifeDrop.Application.Visits.MarkVisitResult.NotFound => Results.NotFound(),
                LifeDrop.Application.Visits.MarkVisitResult.Forbidden => Results.Forbid(),
                LifeDrop.Application.Visits.MarkVisitResult.InvalidState => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidState),
                LifeDrop.Application.Visits.MarkVisitResult.InvalidData => ApiErrors.Problem(StatusCodes.Status400BadRequest, ApiErrors.InvalidData),
                LifeDrop.Application.Visits.MarkVisitResult.Conflict => ApiErrors.Problem(StatusCodes.Status409Conflict, ApiErrors.ConcurrencyConflict),
                _ => ApiErrors.Problem(StatusCodes.Status500InternalServerError, ApiErrors.Unexpected)
            };
        }).RequireAuthorization()
            .WithName("FailVisit").WithTags("Visits").Produces(204).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(409).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/customers", async (
            int? limit,
            DateTimeOffset? cursorCreatedAt,
            Guid? cursorId,
            bool? archived,
            string? q,
            string? type,
            Guid? placeId,
            bool? cooperates,
            Guid? ownerId,
            Guid? createdBy,
            DateOnly? createdFrom,
            DateOnly? createdTo,
            string? specialty,
            string? customerClass,
            bool? hasLocation,
            bool? dealer,
            Guid? provinceId,
            bool? owes,
            HttpContext context, 
            LifeDrop.Application.Customers.ListCustomers listCustomers,
            LifeDrop.Application.Roles.IPermissionStore permissionStore,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var readScope = await permissionStore.GetAccessScopeAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), "customers.read", cancellationToken);
            if (readScope is null) return Results.Forbid();

            // The archive (plan step 4.11) is shown only to those who may restore from it.
            if (archived == true && await permissionStore.GetAccessScopeAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), "customers.approve", cancellationToken) is null)
                return Results.Forbid();

            // Who owes is only told to those who see payments (plan step 5.172).
            if (owes is not null && await LifeDrop.Application.Customers.CustomerFigures.MoneyScopeAsync(permissionStore, new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), cancellationToken) is null)
                return Results.Forbid();

            var filter = new LifeDrop.Application.Customers.CustomerFilter(type, placeId, cooperates, ownerId, createdBy, createdFrom, createdTo, specialty, customerClass, hasLocation, dealer, provinceId, owes);
            var result = archived != true && !filter.IsEmpty
                ? await listCustomers.FilterAsync(new LifeDrop.Domain.Common.TenantId(tenantId), readScope, limit, cursorCreatedAt, cursorId, q, filter, cancellationToken)
                : archived != true && !string.IsNullOrWhiteSpace(q)
                ? await listCustomers.SearchAsync(new LifeDrop.Domain.Common.TenantId(tenantId), readScope, limit, cursorCreatedAt, cursorId, q, cancellationToken)
                : await listCustomers.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), readScope, limit, cursorCreatedAt, cursorId, archived == true, cancellationToken);
            return result.IsValid ? Results.Ok(result.Items) : Results.BadRequest();
        }).RequireAuthorization()
            .WithName("ListCustomers").WithTags("Customers").Produces<List<LifeDrop.Application.Customers.CustomerDto>>(200).ProducesProblem(400).ProducesProblem(401).ProducesProblem(403).ProducesProblem(429).ProducesProblem(503);

        app.MapGet("/customers/{id:guid}", async (
            Guid id, 
            HttpContext context, 
            LifeDrop.Application.Customers.GetCustomer getCustomer,
            LifeDrop.Application.Roles.IPermissionStore permissionStore,
            DatabaseSecurityState securityState,
            CancellationToken cancellationToken) =>
        {
            if (securityState.IsInsecureDbRole) return Results.StatusCode(503);

            var subject = context.User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value;
            var tenant = context.User.FindFirst("tenant_id")?.Value;

            if (!Guid.TryParse(subject, out var actorId) || actorId == Guid.Empty ||
                !Guid.TryParse(tenant, out var tenantId) || tenantId == Guid.Empty)
                return Results.Forbid();

            var readScope = await permissionStore.GetAccessScopeAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.UserId(actorId), "customers.read", cancellationToken);
            if (readScope is null) return Results.Forbid();

            var result = await getCustomer.ExecuteAsync(new LifeDrop.Domain.Common.TenantId(tenantId), new LifeDrop.Domain.Common.CustomerId(id), readScope, cancellationToken);
            return result is null ? Results.NotFound() : Results.Ok(result);}).RequireAuthorization()
            .WithName("GetCustomer").WithTags("Customers").Produces<LifeDrop.Application.Customers.CustomerDto>(200).ProducesProblem(401).ProducesProblem(403).ProducesProblem(404).ProducesProblem(429).ProducesProblem(503);

        using (var scope = app.Services.CreateScope())
        {
            var dataSource = scope.ServiceProvider.GetRequiredService<Npgsql.NpgsqlDataSource>();
            await using var connection = await dataSource.OpenConnectionAsync();
            await using var command = new Npgsql.NpgsqlCommand("SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user", connection);
            await using var reader = await command.ExecuteReaderAsync();
            if (await reader.ReadAsync())
            {
                var roleName = reader.GetString(0);
                var isSuper = reader.GetBoolean(1);
                var isBypass = reader.GetBoolean(2);
                var securityState = scope.ServiceProvider.GetRequiredService<DatabaseSecurityState>();
                if (isSuper || isBypass)
                {
                    securityState.IsInsecureDbRole = true;
                    app.Logger.LogCritical($"BLOCKER: API database role '{roleName}' is superuser or has BYPASSRLS. RLS will not work! Required: A non-superuser role without BYPASSRLS.");
                }
                else
                {
                    app.Logger.LogInformation($"API database role '{roleName}' has correct privileges (no BYPASSRLS/SUPERUSER).");
                }
            }
        }

        LifeDrop.API.Endpoints.RegionTeamEndpoints.MapRegionTeamEndpoints(app);
        LifeDrop.API.Endpoints.PlaceEndpoints.MapPlaceEndpoints(app);
        LifeDrop.API.Endpoints.CatalogEndpoints.MapCatalogEndpoints(app);
        LifeDrop.API.Endpoints.OrderEndpoints.MapOrderEndpoints(app);
        LifeDrop.API.Endpoints.WholesalerEndpoints.MapWholesalerEndpoints(app);
        LifeDrop.API.Endpoints.MarketingEndpoints.MapMarketingEndpoints(app);
        LifeDrop.API.Endpoints.PlanTemplateEndpoints.MapPlanTemplateEndpoints(app);
        LifeDrop.API.Endpoints.DoctorImportEndpoints.MapDoctorImportEndpoints(app);
        LifeDrop.API.Endpoints.LegacyImportEndpoints.MapLegacyImportEndpoints(app);
        LifeDrop.API.Endpoints.PaymentEndpoints.MapPaymentEndpoints(app);
        LifeDrop.API.Endpoints.ReturnEndpoints.MapReturnEndpoints(app);
        LifeDrop.API.Endpoints.TransferEndpoints.MapTransferEndpoints(app);
        LifeDrop.API.Endpoints.SampleEndpoints.MapSampleEndpoints(app);
        LifeDrop.API.Endpoints.FollowUpEndpoints.MapFollowUpEndpoints(app);
        LifeDrop.API.Endpoints.AlertEndpoints.MapAlertEndpoints(app);
        LifeDrop.API.Endpoints.RouteHistoryEndpoints.MapRouteHistoryEndpoints(app);
        LifeDrop.API.Endpoints.ReportEndpoints.MapReportEndpoints(app);
        LifeDrop.API.Endpoints.FeedbackEndpoints.MapFeedbackEndpoints(app);
        LifeDrop.API.Endpoints.NotificationEndpoints.MapNotificationEndpoints(app);
        LifeDrop.API.Endpoints.PushEndpoints.MapPushEndpoints(app);
        LifeDrop.API.Endpoints.PlatformEndpoints.MapPlatformEndpoints(app);
        LifeDrop.API.Endpoints.WordingEndpoints.MapWordingEndpoints(app);
        LifeDrop.API.Endpoints.SavedReportEndpoints.MapSavedReportEndpoints(app);
        LifeDrop.API.Endpoints.FormFieldEndpoints.MapFormFieldEndpoints(app);
        LifeDrop.API.Endpoints.TargetEndpoints.MapTargetEndpoints(app);
        LifeDrop.API.Endpoints.AccountingEndpoints.MapAccountingEndpoints(app);
        LifeDrop.API.Endpoints.LedgerEndpoints.MapLedgerEndpoints(app);
        LifeDrop.API.Endpoints.LedgerReportEndpoints.MapLedgerReportEndpoints(app);
        LifeDrop.API.Endpoints.TreasuryEndpoints.MapTreasuryEndpoints(app);
        LifeDrop.API.Endpoints.PurchasingEndpoints.MapPurchasingEndpoints(app);
        LifeDrop.API.Endpoints.OpeningEndpoints.MapOpeningEndpoints(app);
        LifeDrop.API.Endpoints.ExpenseEndpoints.MapExpenseEndpoints(app);
        LifeDrop.API.Endpoints.ApprovalEndpoints.MapApprovalEndpoints(app);
        LifeDrop.API.Endpoints.WorkApprovalEndpoints.MapWorkApprovalEndpoints(app);
        LifeDrop.API.Endpoints.SiteEndpoints.MapSiteEndpoints(app);
        LifeDrop.API.Endpoints.ChequeEndpoints.MapChequeEndpoints(app);
        LifeDrop.API.Endpoints.DocumentEndpoints.MapDocumentEndpoints(app);
        LifeDrop.API.Endpoints.CustomerCreditEndpoints.MapCustomerCreditEndpoints(app);
        LifeDrop.API.Endpoints.StatementEndpoints.MapStatementEndpoints(app);
        LifeDrop.API.Endpoints.BusinessReportEndpoints.MapBusinessReportEndpoints(app);
        LifeDrop.API.Endpoints.PayablesEndpoints.MapPayablesEndpoints(app);
        LifeDrop.API.Endpoints.SessionEndpoints.MapSessionEndpoints(app);
        LifeDrop.API.Endpoints.AuditEndpoints.MapAuditEndpoints(app);
        LifeDrop.API.Endpoints.ClientErrorEndpoints.MapClientErrorEndpoints(app);
        LifeDrop.API.Endpoints.UserEndpoints.MapUserEndpoints(app);
        LifeDrop.API.Endpoints.RoleEndpoints.MapRoleEndpoints(app);
        LifeDrop.API.Endpoints.PriceVisibilityEndpoints.MapPriceVisibilityEndpoints(app);
        LifeDrop.API.Endpoints.VisitEndpoints.MapVisitEndpoints(app);
        LifeDrop.API.Endpoints.CustomerEndpoints.MapCustomerEndpoints(app);
        LifeDrop.API.Endpoints.ShiftEndpoints.MapShiftEndpoints(app);
        LifeDrop.API.Endpoints.ChannelEndpoints.MapChannelEndpoints(app);

        app.Run();
    }
}






public record FailVisitRequest(string Reason);
public record TokenResponse(string AccessToken, string RefreshToken, string TokenType, DateTime ExpiresAt, DateTime RefreshExpiresAt);
public record CreatedResponse(Guid Id);


