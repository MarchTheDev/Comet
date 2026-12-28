//! Spelling: which words are wrong, and what they may have been.
//!
//! The dictionaries are Hunspell's, built into the app with the front end
//! (`spell/<language>.aff` and `.dic`, see vite.config.ts), so nothing written
//! in a note leaves the computer. A language is read the first time it is
//! asked for. A word is right when any chosen language knows it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use spellbook::Dictionary;
use tauri::{AppHandle, State};

const LANGUAGES: [&str; 6] = ["en", "en-gb", "it", "es", "fr", "de"];
const MAX_WORDS: usize = 20_000;
const MAX_LETTERS: usize = 64;
const MAX_SUGGESTIONS: usize = 5;

/// A language that couldn't be read is kept as `None`, so it is not tried again for every word.
#[derive(Default)]
pub struct Dictionaries(Mutex<HashMap<String, Option<Arc<Dictionary>>>>);

impl Dictionaries {
    fn get(&self, languages: &[String], read: impl Fn(&str) -> Option<String>) -> Vec<(String, Arc<Dictionary>)> {
        let mut loaded = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // A language that was turned off gives its memory back.
        loaded.retain(|language, _| languages.contains(language));
        languages
            .iter()
            .filter(|language| LANGUAGES.contains(&language.as_str()))
            .filter_map(|language| {
                let dictionary = loaded.entry(language.clone()).or_insert_with(|| {
                    let aff = read(&format!("spell/{language}.aff"))?;
                    let dic = read(&format!("spell/{language}.dic"))?;
                    Dictionary::new(&aff, &dic).ok().map(Arc::new)
                });
                dictionary.clone().map(|dictionary| (language.clone(), dictionary))
            })
            .collect()
    }
}

fn known(language: &str, dictionary: &Dictionary, word: &str) -> bool {
    if dictionary.check(word) {
        return true;
    }
    // Italian and French join small words to the next with an apostrophe
    // ("dell'amico"): every part has to be a word, or as short as "l'".
    !language.starts_with("en")
        && word.contains('\'')
        && word.split('\'').all(|part| part.chars().count() < 3 || dictionary.check(part) || dictionary.check(&format!("{part}'")))
}

fn wrong(dictionaries: &[(String, Arc<Dictionary>)], words: Vec<String>) -> Vec<String> {
    if dictionaries.is_empty() {
        return Vec::new();
    }
    words
        .into_iter()
        .take(MAX_WORDS)
        .filter(|word| word.chars().count() <= MAX_LETTERS)
        .filter(|word| !dictionaries.iter().any(|(language, dictionary)| known(language, dictionary, word)))
        .collect()
}

/// How a slip of the keys made this word: a letter not doubled ("aples"), two
/// swapped ("recieve"), one left out ("fligts"), or something else. The first
/// ones are the likeliest, whatever order the dictionary gives.
fn slip(typed: &str, suggestion: &str) -> u8 {
    let (typed, suggestion) = (typed.to_lowercase(), suggestion.to_lowercase());
    let single = |word: &str| { let mut letters: Vec<char> = word.chars().collect(); letters.dedup(); letters };
    let sorted = |word: &str| { let mut letters: Vec<char> = word.chars().collect(); letters.sort_unstable(); letters };
    let mut rest = suggestion.chars();
    if single(&typed) == single(&suggestion) {
        0
    } else if sorted(&typed) == sorted(&suggestion) {
        1
    } else if typed.chars().all(|letter| rest.any(|other| other == letter)) {
        2
    } else {
        3
    }
}

/// The likeliest slips first; among equals, the best guess of every language before the second of any.
fn suggestions(dictionaries: &[(String, Arc<Dictionary>)], word: &str) -> Vec<String> {
    if word.chars().count() > MAX_LETTERS {
        return Vec::new();
    }
    let mut found: Vec<(u8, usize, String)> = Vec::new();
    for (_, dictionary) in dictionaries {
        let mut list = Vec::new();
        dictionary.suggest(word, &mut list);
        for (rank, suggestion) in list.into_iter().enumerate() {
            if !found.iter().any(|(_, _, other)| *other == suggestion) {
                found.push((slip(word, &suggestion), rank, suggestion));
            }
        }
    }
    found.sort_by_key(|(slip, rank, _)| (*slip, *rank));
    found.into_iter().take(MAX_SUGGESTIONS).map(|(_, _, suggestion)| suggestion).collect()
}

fn asset(app: &AppHandle, path: &str) -> Option<String> {
    String::from_utf8(app.asset_resolver().get(path.to_string())?.bytes).ok()
}

/// The words of the list that no chosen language knows.
#[tauri::command(async)]
pub fn spell_check(app: AppHandle, dictionaries: State<'_, Dictionaries>, words: Vec<String>, languages: Vec<String>) -> Vec<String> {
    wrong(&dictionaries.get(&languages, |path| asset(&app, path)), words)
}

#[tauri::command(async)]
pub fn spell_suggest(app: AppHandle, dictionaries: State<'_, Dictionaries>, word: String, languages: Vec<String>) -> Vec<String> {
    suggestions(&dictionaries.get(&languages, |path| asset(&app, path)), &word)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The dictionaries as the front end's build left them, which is what goes into the app.
    fn load(languages: &[&str]) -> Vec<(String, Arc<Dictionary>)> {
        let languages: Vec<String> = languages.iter().map(|language| language.to_string()).collect();
        Dictionaries::default().get(&languages, |path| std::fs::read_to_string(std::path::Path::new("../dist").join(path)).ok())
    }
    fn words(list: &[&str]) -> Vec<String> {
        list.iter().map(|word| word.to_string()).collect()
    }

    #[test]
    fn every_language_is_built_in() {
        assert_eq!(load(&LANGUAGES).len(), LANGUAGES.len());
        assert!(load(&["../en", "xx"]).is_empty());
    }

    #[test]
    fn a_word_is_right_when_any_language_knows_it() {
        let text = ["The", "colour", "don't", "recieve", "perché", "dell'amico", "scirvere"];
        assert_eq!(wrong(&load(&["en"]), words(&text)), ["colour", "recieve", "perché", "dell'amico", "scirvere"]);
        assert_eq!(wrong(&load(&["en", "en-gb", "it"]), words(&text)), ["recieve", "scirvere"]);
        assert!(wrong(&[], words(&text)).is_empty());
    }

    #[test]
    fn a_wrong_word_gets_suggestions_from_each_language() {
        for (typed, meant) in [("recieve", "receive"), ("Aples", "Apples"), ("leter", "letter"), ("Fligts", "Flights"), ("tomorow", "tomorrow"), ("becuase", "because")] {
            assert_eq!(suggestions(&load(&["en"]), typed)[0], meant);
        }
        let both = suggestions(&load(&["en", "it"]), "scirvere");
        assert!(both.contains(&"scrivere".to_string()), "{both:?}");
        assert!(both.len() <= MAX_SUGGESTIONS);
    }
}
