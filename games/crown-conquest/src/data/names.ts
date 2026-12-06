// Name pools for commanders and generated places, by cultural group.

const POOLS: Record<string, [string[], string[]]> = {
  english: [["John", "Richard", "Thomas", "William", "Henry", "Edmund", "Walter", "Robert", "Hugh", "Ralph"], ["Talbot", "Neville", "Percy", "Beaufort", "Stafford", "Courtenay", "Grey", "Scales", "Howard", "Fiennes"]],
  scottish: [["James", "Archibald", "Alexander", "Patrick", "David", "Andrew"], ["Douglas", "Stewart", "Hamilton", "Gordon", "Lindsay", "Crichton"]],
  french: [["Jean", "Louis", "Pierre", "Gilles", "Arthur", "Charles", "Étienne", "Guillaume", "Antoine"], ["de Dunois", "de Richemont", "de Xaintrailles", "de La Hire", "de Brézé", "de Bueil", "d'Estouteville", "de Gaucourt"]],
  german: [["Albrecht", "Konrad", "Heinrich", "Friedrich", "Ulrich", "Johann", "Wilhelm", "Georg", "Kaspar"], ["von Plauen", "von Hohenlohe", "von Schaumberg", "von Wolkenstein", "von Rechberg", "von Erbach", "von Stauffenberg", "von Bülow"]],
  italian: [["Francesco", "Niccolò", "Bartolomeo", "Jacopo", "Federico", "Roberto", "Carlo", "Sigismondo"], ["Piccinino", "Colleoni", "da Montefeltro", "Sanseverino", "Malatesta", "Gattamelata", "Orsini", "Colonna"]],
  iberian: [["Álvaro", "Rodrigo", "Pedro", "Juan", "Alfonso", "Gonzalo", "Diego", "Fernando", "Nuno"], ["de Luna", "Ponce de León", "Manrique", "de Mendoza", "Pacheco", "de Zúñiga", "de Castro", "Álvares"]],
  slavic: [["Jan", "Mikołaj", "Piotr", "Zbigniew", "Dmitry", "Ivan", "Vasily", "Jiří", "Bohuslav", "Vytautas"], ["Tęczyński", "Oleśnicki", "Gasztołd", "Shuisky", "Obolensky", "z Poděbrad", "Žižka", "Radziwiłł"]],
  nordic: [["Erik", "Karl", "Sten", "Olof", "Nils", "Bengt", "Christian", "Henrik"], ["Bonde", "Sture", "Oxenstierna", "Trolle", "Bielke", "Rosenkrantz", "Gyldenstierne"]],
  hungarian: [["János", "Miklós", "László", "Pál", "Mihály", "István"], ["Hunyadi", "Újlaki", "Szilágyi", "Garai", "Kinizsi", "Rozgonyi"]],
  greek: [["Constantine", "Demetrios", "Thomas", "Manuel", "Theodore", "Loukas"], ["Palaiologos", "Notaras", "Kantakouzenos", "Laskaris", "Rhalles", "Komnenos"]],
  balkan: [["Đurađ", "Stefan", "Vlad", "Radu", "Mircea", "Lazar", "Gjergj"], ["Branković", "Dragulescu", "Kosača", "Musachi", "Dukagjini", "Basarab"]],
  turkic: [["Mehmed", "Murad", "Turahan", "Ishak", "Hadım", "Karaca", "Mahmud", "Ali"], ["Bey", "Pasha", "Beg", "Ağa"]],
  arabic: [["Abu Bakr", "Yusuf", "Ali", "Ahmad", "Hasan", "Ibrahim", "Uthman"], ["ibn Said", "al-Zayyani", "ibn Hafs", "al-Wattasi", "ibn Nasr", "al-Hakim"]],
};

const CULTURE: Record<string, string> = {
  england: "english", ireland: "english", scotland: "scottish", france: "french", brittany: "french", burgundy: "french", lorraine: "french", savoy: "french",
  castile: "iberian", aragon: "iberian", portugal: "iberian", navarre: "iberian", granada: "arabic", morocco: "arabic", tlemcen: "arabic", hafsid: "arabic", mamluk: "arabic",
  austria: "german", bavaria: "german", saxony: "german", brandenburg: "german", pomerania: "german", hansa: "german", brunswick: "german", hesse: "german", palatinate: "german", swiss: "german", teutonic: "german",
  milan: "italian", genoa: "italian", venice: "italian", florence: "italian", papal: "italian", naples: "italian", cyprus: "french",
  denmark: "nordic", sweden: "nordic", bohemia: "slavic", poland: "slavic", lithuania: "slavic", novgorod: "slavic", muscovy: "slavic",
  hungary: "hungarian", serbia: "balkan", bosnia: "balkan", albania: "balkan", wallachia: "balkan", moldavia: "balkan",
  byzantium: "greek", trebizond: "greek", ottoman: "turkic", karaman: "turkic", crimea: "turkic", horde: "turkic", aqqoyunlu: "turkic",
};

export function commanderName(kingdom: string, r: () => number): string {
  const [first, last] = POOLS[CULTURE[kingdom] ?? "english"];
  const a = first[Math.floor(r() * first.length)], b = last[Math.floor(r() * last.length)];
  return CULTURE[kingdom] === "turkic" ? `${a} ${b}` : `${a} ${b}`;
}
