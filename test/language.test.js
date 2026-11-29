import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const languageScript = await readFile(new URL('../language.js', import.meta.url), 'utf8');

function createLanguagePage(savedLanguage = null) {
  const documentListeners = {};
  const toggleListeners = {};
  const toggle = {
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    addEventListener(name, listener) {
      toggleListeners[name] = listener;
    }
  };
  const description = { content: '' };
  const document = {
    title: 'Papyrus Bilingual High School | Excellence in Education',
    documentElement: { lang: 'en' },
    body: {},
    addEventListener(name, listener) {
      documentListeners[name] = listener;
    },
    createTreeWalker() {
      return { nextNode: () => null };
    },
    querySelector(selector) {
      if (selector === 'meta[name="description"]') return description;
      if (selector === '[data-language-toggle]') return toggle;
      return null;
    },
    querySelectorAll() {
      return [];
    }
  };
  const localStorage = {
    getItem: () => savedLanguage,
    setItem: (_key, value) => { savedLanguage = value; }
  };

  vm.runInNewContext(languageScript, {
    document,
    localStorage,
    NodeFilter: { SHOW_TEXT: 4 },
    window: {}
  });
  documentListeners.DOMContentLoaded();

  return { document, toggle, toggleListeners };
}

test('language button shows the active language and updates when switched', () => {
  const { document, toggle, toggleListeners } = createLanguagePage();

  assert.equal(document.documentElement.lang, 'en');
  assert.equal(toggle.textContent, 'EN');

  toggleListeners.click();
  assert.equal(document.documentElement.lang, 'fr');
  assert.equal(toggle.textContent, 'FR');

  toggleListeners.click();
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(toggle.textContent, 'EN');
});

test('language button shows French when French is restored from storage', () => {
  const { document, toggle } = createLanguagePage('fr');

  assert.equal(document.documentElement.lang, 'fr');
  assert.equal(toggle.textContent, 'FR');
});
