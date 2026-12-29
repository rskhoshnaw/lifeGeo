namespace LifeDrop.Mobile.Visits;

// The step bar of an order in the warehouse and of a delivery (plan step 5.144-5): the names of the bar are status names, and Done says how many
// of them are behind. Null for a status that is not on the line (failed, cancelled, unknown): no bar.
public static class OrderSteps
{
    public static readonly IReadOnlyList<string> Warehouse = ["placed", "preparing", "ready", "handed_over"];
    public static readonly IReadOnlyList<string> Delivery = ["handed_over", "picked_up", "on_the_way", "delivered"];

    // Preparing is work in progress, so only "placed" is behind it; a ready order still waits to be handed over. An order that the driver already has is done for the warehouse.
    public static int? WarehouseDone(string status) => status switch
    {
        "placed" or "preparing" => 1,
        "ready" => 3,
        "handed_over" or "picked_up" or "on_the_way" or "delivered" => 4,
        _ => null
    };

    public static int? DeliveryDone(string status) => status switch
    {
        "handed_over" => 1,
        "picked_up" => 2,
        "on_the_way" => 3,
        "delivered" => 4,
        _ => null
    };
}
