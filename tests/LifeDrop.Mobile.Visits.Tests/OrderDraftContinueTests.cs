using LifeDrop.Mobile.Appearance;
using LifeDrop.Mobile.Visits;
using Xunit;

namespace LifeDrop.Mobile.Visits.Tests;

// A saved draft goes back into an order (plan step 5.144-11).
public class OrderDraftContinueTests
{
    private static readonly Guid Product = Guid.NewGuid(), City = Guid.NewGuid(), Other = Guid.NewGuid();

    private static OrderDraft Loaded()
    {
        var draft = new OrderDraft(Guid.NewGuid());
        draft.Load([new PricedProduct(Product, "P-1", "Sample", null, null, null, "box", "USD", 2m, 2m)],
            [new OrderWarehouse(City, "W-1", "City", "company", true), new OrderWarehouse(Other, "W-2", "Other", "company", false)]);
        return draft;
    }

    private static SavedOrderDraft Saved(Guid? warehouse, params OrderLineInput[] lines) => new(Guid.NewGuid(), null, null, null, warehouse, "soon", lines, DateTimeOffset.UnixEpoch);

    [Fact]
    public void TheWarehouseNoteAndQuantitiesComeBack()
    {
        var draft = Loaded();

        Assert.Equal(0, draft.Continue(Saved(Other, new OrderLineInput(Product, 3m))));

        Assert.Equal(((Guid?)Other, "soon", 3m), (draft.WarehouseId, draft.Note, draft.QuantityOf(Product)));
    }

    [Fact]
    public void WhatCannotBeOrderedNowIsCountedAndAGoneWarehouseIsNotTaken()
    {
        var draft = Loaded();

        Assert.Equal(1, draft.Continue(Saved(Guid.NewGuid(), new OrderLineInput(Product, 1m), new OrderLineInput(Guid.NewGuid(), 5m))));

        Assert.Equal((Guid?)City, draft.WarehouseId);
        Assert.Single(draft.Lines);
    }

    // Drafts are for whoever may write an order, and nobody else.
    [Fact]
    public void DraftsStandWhereTheOrderDoes()
    {
        Assert.True(new AppMenu(p => p == "orders.create", new HashSet<string>()).Allows(Place.Drafts));
        Assert.False(new AppMenu(p => p == "orders.read", new HashSet<string>()).Allows(Place.Drafts));
        Assert.False(new AppMenu(_ => true, new HashSet<string> { "orders" }).Allows(Place.Drafts));
    }
}
