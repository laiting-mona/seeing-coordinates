"""Generate data/word_guards.json: real words the question parser must not read as a misspelt name or cue.

Last edited: 2026-11-27: first version. The parser accepts near spellings of a name (桑塔各 for 桑塔格, Sontga for
Sontag) and of a cue phrase (出楚 for 出處). A near spelling that is itself a word is not a typo: 維基 is not 維吉
(Weegee), "documentary" is not "documenta", "wall text" is not Jeff Wall. This script looks those words up in two
word lists and writes them to one file, which graph_build.py embeds in graph.json under lexicon.guards.

  english            words of zipf frequency >= 3.0 (wordfreq) that equal a one-word English form of a person, work or
                     exhibition, or lie within typo distance of any one-word form
  english_frequent   those of zipf frequency >= 3.5 that equal a one-word form (a person is named by one only when
                     the word is capitalised)
  chinese            dictionary words (jieba, converted to Traditional characters with OpenCC) that have the same
                     toneless syllables as a name form or a cue phrase, plus query_lexicon.json "not_typos"

Usage (repository root; needs the alias forms of the current graph):
    cd api && npm run build && node dist/src/eval/dumpForms.js && cd ..
    pip install wordfreq jieba opencc-python-reimplemented rapidfuzz
    python tools/build_word_guards.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORMS_JSON = ROOT / "build/alias_forms.json"
LEXICON_JSON = ROOT / "data/query_lexicon.json"
PINYIN_TS = ROOT / "api/src/text/pinyinData.ts"
OUT = ROOT / "data/word_guards.json"
ZIPF_WORD, ZIPF_FREQUENT = 3.0, 3.5
MIN_TYPO_LENGTH = 5              # MentionFinder.MIN_LATIN_TYPO
LONG_TOKEN = 9                   # tokens this long may differ by two edits
NAMED_BY_ONE_WORD = ("person", "work", "event")
HANZI = re.compile(r"^[一-鿿]+$")


MAX_READINGS, MAX_KEYS = 3, 16   # api/src/text/pinyin.ts


def syllable_table() -> dict[str, list[str]]:
    """character -> readings (main first, at most three), read from the table the parser itself uses."""
    packed = re.search(r'PINYIN_GROUPS = "([^"]+)"', PINYIN_TS.read_text(encoding="utf-8")).group(1)
    main, others = {}, {}
    for group in packed.split(";"):
        syllable, members = group.split(":")
        for char, mark in re.findall(r"(.)(\*?)", members):
            if mark:
                others.setdefault(char, []).append(syllable)
            else:
                main[char] = syllable
    return {char: ([syllable] + others.get(char, []))[:MAX_READINGS] for char, syllable in main.items()}


def sound_keys(text: str, table: dict[str, list[str]]) -> list[str]:
    """Every sound key the text can be read as, at most 16 (same order and cap as soundKeys in pinyin.ts)."""
    keys = [""]
    for char in text:
        grown = []
        for key in keys:
            for syllable in table.get(char, [char]):
                if len(grown) < MAX_KEYS:
                    grown.append(f"{key}'{syllable}" if key else syllable)
        keys = grown
    return keys


def english_guards(latin_forms: list[list]) -> tuple[list[str], list[str]]:
    """(english, english_frequent) as described in the module docstring."""
    from rapidfuzz.distance import OSA
    from wordfreq import iter_wordlist, zipf_frequency
    single = {form: node_type for form, _id, _tier, node_type in latin_forms if " " not in form}
    by_length: dict[int, list[str]] = {}
    for form in single:
        if len(form) >= MIN_TYPO_LENGTH:
            by_length.setdefault(len(form), []).append(form)
    words, frequent = set(), set()
    for word in iter_wordlist("en"):
        zipf = zipf_frequency(word, "en")
        if zipf < ZIPF_WORD:
            break                                   # the list is sorted by frequency
        if not word.isascii() or not word.isalpha() or len(word) < 4:
            continue
        if single.get(word) in NAMED_BY_ONE_WORD:
            words.add(word)
            if zipf >= ZIPF_FREQUENT:
                frequent.add(word)
        if word in single or len(word) < MIN_TYPO_LENGTH:
            continue
        limit = 2 if len(word) >= LONG_TOKEN else 1
        near = (form for size in range(len(word) - limit, len(word) + limit + 1) for form in by_length.get(size, []))
        if any(OSA.distance(word, form, score_cutoff=limit) <= limit for form in near):
            words.add(word)
    return sorted(words), sorted(frequent)


def dictionary_words() -> set[str]:
    """jieba's dictionary in Traditional characters (Taiwan standard), hanzi-only words of two to six characters."""
    import jieba
    from opencc import OpenCC
    convert = OpenCC("s2tw").convert
    words = set()
    with open(Path(jieba.__file__).parent / "dict.txt", encoding="utf-8") as fh:
        for line in fh:
            word, freq, *_ = line.split()
            if int(freq) >= 3 and 2 <= len(word) <= 6 and HANZI.match(word):
                words.add(convert(word))
    return words


def chinese_guards(cjk_forms: list[list], lexicon: dict) -> list[str]:
    """Dictionary words that sound like a name form or a plain cue phrase but are different words."""
    table = syllable_table()
    cues = {cue for group in lexicon["intent_cues"].values() for cue in group if HANZI.match(cue)}
    names = {form for form, *_ in cjk_forms if HANZI.match(form)}
    own = names | cues
    keys = {key for text in own for key in sound_keys(text, table)}
    alike = {word for word in dictionary_words() if word not in own and keys.intersection(sound_keys(word, table))}
    return sorted(alike | set(lexicon.get("not_typos", [])))


def main() -> None:
    forms = json.loads(FORMS_JSON.read_text(encoding="utf-8"))
    lexicon = json.loads(LEXICON_JSON.read_text(encoding="utf-8"))
    english, frequent = english_guards(forms["latin"])
    chinese = chinese_guards(forms["cjk"], lexicon)
    about = ("Generated by tools/build_word_guards.py from wordfreq, jieba and OpenCC; do not edit by hand "
             "(add a missing Chinese word to query_lexicon.json \"not_typos\" and rerun). "
             "Real words the parser must not read as a misspelt name or cue. Last generated: 2026-11-27.")
    OUT.write_text(json.dumps({"_about": about, "english": english, "english_frequent": frequent, "chinese": chinese},
                              ensure_ascii=False, indent=0) + "\n", encoding="utf-8", newline="\n")
    print(f"{OUT.name}: english {len(english)}, english_frequent {len(frequent)}, chinese {len(chinese)}, {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
