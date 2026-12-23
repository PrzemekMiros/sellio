// Conservative local shortcut, shared by the inbox and translation API.
// Normalize accents so messages typed without Polish characters work too.
const normalize = text => text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '');
const polish = new Set(`dzien dobry dobrywieczor witam czesc dziekuje dziekujemy dzieki prosze przepraszam pozdrawiam pozdrawiamy czy tak nie jest jestem mamy mam bedzie beda bede mozna moge moze moglby mogliby pan pani panstwo zamowienie zamowienia zamowieniu zamowilem zamowilam przesylka przesylki przesylke paczka paczki paczke dostawa dostawy dostawe dostarczenie otrzymalem otrzymalam dotarla dotarlo dotrze wysylka wysylki wysylke wyslane wyslany wyslana wyslemy wyslac wysylamy dzis dzisiaj jutro wczoraj kiedy gdzie ktory ktora ktore jaki jaka jakie jeszcze juz rowniez tylko wszystko brakuje potrzebuje faktura faktury fakture zdjecie zdjecia produkt produktu dostepny dostepne kolor kolorze rozmiar zwrot zwrotu pieniadze pieniedzy zakup zakupu pomoc pomocy odpowiedz odpowiedzi wiadomosc wiadomosci potwierdzam zgadza zgadzam sprawdze sprawdzic sprawdzilem sprawdzilam zalaczniku zalaczam przesylam otrzymalismy zostanie zostal zostala zostalo wyslana wyslane adres adresu numer numerem to na do za od w z o i sie ze ale dla jak co ten ta tego tej tym u mnie nam namysle bardzo serdecznie`.split(/\s+/));
const distinctive = new Set(`witam czesc dziekuje dziekujemy dzieki prosze przepraszam pozdrawiam pozdrawiamy potwierdzam zamowienie zamowilem zamowilam przesylka otrzymalem otrzymalam wysylka fakture zdjecie sprawdze przesylam`.split(' '));
// A Polish greeting/name must not hide a foreign or mixed-language message.
const foreign = new Set(`hello hi please thanks thank you your the this that my have has would could will where when received missing order delivery arrived tomorrow guten danke bitte ich ist nicht meine mein und die das sie bonjour merci vous votre avec pour commande livraison hola gracias por favor pedido entrega buongiorno grazie vorrei ordine szia koszonom rendeles dekuji dekujeme prosim objednavka objednavky zasilka zasilky kdy bude doruceni krabice obsah dakujem dakujeme kedy zasielka zasielky dorucenie balika objednavku dorucena multumesc comanda livrare bedankt bestelling levering dekoju uzsakyma siunta tack leverans bestallning obrigado obrigada encomenda entrega`.split(' '));

export function isPolishMessage(text) {
  const content = text.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '');
  const words = normalize(content).match(/\p{L}+/gu) || [];
  if (/[ěščřůťďňľĺŕșț]|\p{Script=Cyrillic}/iu.test(content) || !words.length || words.some(word => foreign.has(word))) return false;
  const matches = words.filter(word => polish.has(word));
  const distinct = new Set(matches);
  return (distinct.size >= 2 && matches.length / words.length >= 0.3)
    || (words.length <= 3 && words.some(word => distinctive.has(word)) && matches.length === words.length)
    || (words.length === 1 && ['tak', 'nie'].includes(words[0]));
}
