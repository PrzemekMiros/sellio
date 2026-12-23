import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPolishMessage } from '../src/lib/polish-message.mjs';

test('recognizes Polish messages, short replies and text without accents', () => {
  for (const text of ['Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?', 'Dzien dobry, kiedy bedzie dostawa?', 'Dziękuję!', 'Tak', 'Nie', 'Proszę o fakturę na biuro@example.com.', 'Zamówienie ABC-123 kosztuje 123,45 zł. Proszę o pomoc.', 'Czy produkt GardenPro 40V jest dostępny?', 'Witam, przesyłka nie dotarła.']) {
    assert.equal(isPolishMessage(text), true, text);
  }
});

test('does not classify foreign, mixed, ambiguous or identifier-only text as Polish', () => {
  for (const text of ['', '123456', 'OK', 'https://example.pl/dziekuje', 'Hello Łukasz, where is my order?', 'Dzień dobry! Could you send the invoice?', 'Gracias por la información', 'Guten Tag, ist die Bestellung versandt?', 'Bonjour, où est ma commande?', 'Köszönöm szépen!', 'Buongiorno, il mio ordine è arrivato.', 'Merci', 'Super', 'Dobrý den, kdy bude produkt na skladě?', 'Dobry den, kdy bude produkt na sklade?', 'Obsah', 'Krabice', 'Dobrý deň, kedy bude objednávka na sklade?', 'Dobry den, kedy bude produkt na sklade?', 'Dzień dobry, коли буде доставка?']) {
    assert.equal(isPolishMessage(text), false, text);
  }
});
