namespace LifeDrop.Infrastructure.Places;

// Owner request 2026-12-22 (plan step 5.116): the province capitals Erbil, Sulaimani, Duhok and Kirkuk come first in every list of cities and provinces,
// in whichever language their name was typed. The rest keeps its order. The spellings are compared after place_name_norm (migration 0056).
internal static class CapitalOrder
{
    private static readonly string[][] Capitals =
    [
        ["erbil", "arbil", "irbil", "hewler", "hawler", "اربیل", "هەولێر"],
        ["sulaymaniyah", "sulaimaniyah", "sulaimani", "sulaymani", "slemani", "سلێمانی", "السلیمانیة", "السلیمانیه", "سلیمانیه", "سلیمانیة"],
        ["duhok", "dohuk", "dahuk", "دهۆک", "دهوک"],
        ["kirkuk", "کەرکووک", "کەرکوک", "کرکوک"],
    ];

    // A SQL expression: 1 to 4 for a capital, 5 for every other row. The alias names a table with name, name_ckb, name_ar and name_en.
    public static string Rank(string alias)
    {
        var names = $"ARRAY[place_name_norm({alias}.name), place_name_norm({alias}.name_ckb), place_name_norm({alias}.name_ar), place_name_norm({alias}.name_en)]";
        var cases = Capitals.Select((spellings, i) => $"WHEN {names} && ARRAY[{string.Join(", ", spellings.Select(s => $"'{s}'"))}] THEN {i + 1}");
        return $"CASE {string.Join(" ", cases)} ELSE 5 END";
    }
}
