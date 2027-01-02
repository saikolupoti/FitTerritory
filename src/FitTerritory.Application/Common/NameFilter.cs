using System.Globalization;
using System.Text;

namespace FitTerritory.Application.Common;

// Refuses common rude words in names that other players see. It cannot know every spelling or
// language, so it keeps to clear cases and avoids refusing honest names.
public static class NameFilter
{
    // Refused as a whole word only, because they also appear inside ordinary words and names.
    private static readonly HashSet<string> Words = new(StringComparer.Ordinal)
    {
        "ass", "arse", "anal", "anus", "boob", "boobs", "tits", "cock", "cocks", "cum", "dick", "dicks", "fag", "fags",
        "fuk", "fuks", "fuker", "homo", "hoe", "jizz", "kkk", "nazi", "negro", "paki", "penis", "piss", "poon", "porn", "porno",
        "rape", "rapist", "sex", "sexy", "shit", "shits", "slut", "sluts", "spic", "tit", "twat", "vagina", "wank", "wanker",
        "whore", "whores", "coon", "chink", "dyke", "tranny", "retard", "hitler",
        // Hindi and Telugu, as written in English letters
        "bkl", "randi", "gandu", "gand", "gaand", "lund", "lauda", "lavda", "loda", "lodu", "chut", "choot", "harami",
        "tatti", "bhosda", "hijra", "lanja", "lanjaa", "modda", "pooku", "puku", "erripuku", "kojja", "dengey",
    };

    // Refused wherever they appear: no ordinary word contains them.
    private static readonly string[] Parts =
    {
        "fuck", "phuck", "motherf", "nigger", "nigga", "faggot", "cunt", "bitch", "asshole", "arsehole", "bullshit",
        "dickhead", "cocksuck", "blowjob", "handjob", "bastard", "childporn", "pedophil", "paedophil",
        "chutiy", "chootiy", "madarchod", "maderchod", "behenchod", "bhenchod", "benchod", "bahenchod", "bhosdi", "bhosadi",
        "gandmar", "lanjakodak", "lanjakoduk", "lanjamunda", "dengulata", "moddaguduv", "naakodaka",
    };

    public static void Check(string name)
    {
        if (IsRude(name)) throw new AppException("That name is not allowed. Try another.");
    }

    public static bool IsRude(string name)
    {
        var words = Plain(name).Split(' ', StringSplitOptions.RemoveEmptyEntries);
        // Letters written apart, such as "s h i t", read as one word too.
        var all = words.Append(string.Concat(name.ToLowerInvariant().Split(Breaks, StringSplitOptions.RemoveEmptyEntries).Where(w => w.Length == 1))).Where(w => !Honest.Contains(w));
        return all.SelectMany(w => new[] { w, Squeeze(w, 1), Squeeze(w, 2) })
            .Any(w => Words.Contains(w) || Parts.Any(p => w.Contains(p, StringComparison.Ordinal)));
    }

    private static readonly char[] Breaks = { ' ', '.', '-', '_', '*', ',' };
    private static readonly string[] Honest = { "scunthorpe" };

    // Lower case, without accents. Look-alike digits and signs are read as letters when a word has
    // enough real letters ("sh1t"), and also left out ("shit1"), but "Player 455" stays a number.
    private static string Plain(string name)
    {
        var clean = new StringBuilder();
        foreach (var c in name.Normalize(NormalizationForm.FormKD))
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
                clean.Append(char.IsLetterOrDigit(c) || LookAlike(c) != c ? char.ToLowerInvariant(c) : ' ');

        var text = new StringBuilder();
        foreach (var word in clean.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            if (word.Count(char.IsLetter) >= word.Count(c => !char.IsLetter(c))) Add(word.Select(LookAlike));
            Add(word);
        }
        return text.ToString();

        void Add(IEnumerable<char> word)
        {
            foreach (var c in word) text.Append(char.IsLetter(c) ? c : ' ');
            text.Append(' ');
        }
    }

    private static char LookAlike(char c) => c switch
    {
        '0' => 'o', '1' or '!' or '|' => 'i', '3' => 'e', '4' or '@' => 'a', '5' or '$' => 's', '7' => 't', _ => c
    };

    // Letters repeated three times or more, as in "shiiit", become `keep` letters. Ordinary doubles stay.
    private static string Squeeze(string word, int keep)
    {
        var text = new StringBuilder();
        for (int i = 0, end; i < word.Length; i = end)
        {
            for (end = i; end < word.Length && word[end] == word[i]; ) end++;
            text.Append(word[i], end - i >= 3 ? keep : end - i);
        }
        return text.ToString();
    }
}
