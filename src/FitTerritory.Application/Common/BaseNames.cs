using System.Globalization;
using System.Text;

namespace FitTerritory.Application.Common;

// Names players give their land. Everyone sees them, so only plain text on one line.
public static class BaseNames
{
    public const int MaxLength = 24;

    public static string Clean(string? value)
    {
        var text = new StringBuilder();
        foreach (var rune in (value ?? "").Normalize(NormalizationForm.FormC).EnumerateRunes())
        {
            if (Rune.IsWhiteSpace(rune)) { if (text.Length > 0 && text[^1] != ' ') text.Append(' '); continue; }
            var kind = Rune.GetUnicodeCategory(rune);
            // Some languages and emoji need joiners; the other invisible characters only hide or reorder text.
            bool joiner = rune.Value is 0x200C or 0x200D;
            if (!joiner && kind is UnicodeCategory.Control or UnicodeCategory.Format or UnicodeCategory.PrivateUse
                or UnicodeCategory.OtherNotAssigned) continue;
            text.Append(rune.ToString());
        }
        var name = text.ToString().Trim();
        int length = name.EnumerateRunes().Count();
        if (length < 2 || !name.EnumerateRunes().Any(Rune.IsLetterOrDigit))
            throw new AppException("Give your land a name of at least 2 letters.");
        if (length > MaxLength)
            throw new AppException($"The name is too long (max {MaxLength}).");
        NameFilter.Check(name);
        return name;
    }
}
