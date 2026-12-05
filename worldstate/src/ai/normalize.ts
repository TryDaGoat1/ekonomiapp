/**
 * Normalisering av fritext innan tolkning: små bokstäver, svenska → engelska nyckelord,
 * rättning av stavfel mot ett ordförråd och omskrivning av vardagliga fraser till kanoniska order.
 * Gör den lokala rådgivaren tolerant ("Improv our relationship with Canda" fungerar).
 */

/** Ordförråd som stavfel rättas mot (bara ord med minst 4 bokstäver). */
const VOCAB = [
  "improve", "improvement", "relations", "relationship", "relation", "better", "closer", "stronger", "friendlier", "friendship",
  "alliance", "allies", "sanction", "sanctions", "embargo", "declare", "invade", "invasion", "attack", "peace", "ceasefire",
  "trade", "agreement", "tariff", "tariffs", "invest", "investment", "infrastructure", "research", "technology", "military",
  "defense", "defence", "budget", "taxes", "income", "currency", "migration", "immigration", "refugees", "recognize",
  "condemn", "independence", "support", "offensive", "defensive", "mobilize", "weapons", "annex", "union", "briefing",
  "situation", "cooperation", "economy", "education", "healthcare", "hospital", "propose", "proposal", "negotiate",
  "ambassador", "diplomatic", "diplomacy", "visit", "lower", "raise", "increase", "decrease", "reduce", "spending",
  "nuclear", "renewable", "energy", "withdraw", "leave", "join", "membership", "membership", "treaty", "federation",
  "humanitarian", "assistance", "strengthen", "deepen", "normalize", "apologize", "expel", "punish", "threaten",
  "conscription", "reserves", "counteroffensive", "separatists", "referendum", "government", "democracy", "republic",
  "monarchy", "election", "elections", "police", "corruption", "climate", "space", "program", "programme", "build",
  "army", "armies", "troops", "rename", "recruit", "merge", "split", "disband", "frontline", "closer", "towards", "capital",
  "spies", "espionage", "sabotage", "propaganda", "cyberattack", "intelligence", "concessions", "airstrike", "bomb", "white",
  "invite", "exercise", "coalition", "create", "found", "establish", "members", "abbreviation", "called", "named",
  "request", "reinforcements", "ammunition", "equipment", "soldiers", "positions", "deployments", "share", "help",
];

/** Svenska ord och fraser → engelska motsvarigheter (enkla, ordvisa). */
const SV: [RegExp, string][] = [
  [/\bförbättra\w*/g, "improve"], [/\bbättre\b/g, "better"], [/\brelation(en|erna|er)?\b/g, "relations"], [/\bförhållande\w*/g, "relations"],
  [/\bförklara krig\w*/g, "declare war"], [/\bkrig\w*/g, "war"], [/\bfred\w*/g, "peace"], [/\bvapenvila\w*/g, "ceasefire"],
  [/\ballians\w*/g, "alliance"], [/\bförsvarspakt\w*/g, "defense pact"], [/\bsanktion\w*/g, "sanctions"], [/\bhandel\w*/g, "trade"], [/\bsälj\w*/g, "sell"], [/\bexporter\w*/g, "export"], [/\bolja\w*/g, "oil"], [/\bspannmål\w*/g, "grain"], [/\bmineral\w*/g, "minerals"], [/\bhalvledare\w*/g, "chips"], [/\butrustning\w*/g, "equipment"],
  [/\bfrihandelsavtal\w*/g, "free trade agreement"], [/\binvestera\w*/g, "invest"], [/\bskatt\w*/g, "tax"], [/\bsänk\w*/g, "lower"],
  [/\bhöj\w*/g, "raise"], [/\bstöd\w*/g, "support"], [/\bvapen\b/g, "weapons"], [/\bskicka\b/g, "send"], [/\bsjälvständighet\w*/g, "independence"],
  [/\berkänn\w*/g, "recognize"], [/\bfördöm\w*/g, "condemn"], [/\banfall\w*/g, "attack"], [/\binvader\w*/g, "invade"],
  [/\bmobiliser\w*/g, "mobilize"], [/\boffensiv\w*/g, "offensive"], [/\bförsvar\w*/g, "defense"], [/\bmed\b/g, "with"], [/\bmot\b/g, "against"],
  [/\bgå med i\b/g, "join"], [/\blämna\b/g, "leave"], [/\bgå ur\b/g, "leave"], [/\bbistånd\w*/g, "aid"], [/\bhjälp\w*/g, "help"],
  [/\bber? (\S+ )?om\b/g, "ask $1for"], [/\bmilitär\w*/g, "military"], [/\bvisa\b/g, "show"], [/\bfå se\b/g, "see"], [/\bposition\w*/g, "positions"],
  [/\bsoldat\w*/g, "soldiers"], [/\bförstärkning\w*/g, "reinforcements"], [/\bunderrättelse\w*/g, "intelligence"], [/\boss\b/g, "us"],
  [/\bstatsbesök\w*/g, "state visit"], [/\bbesök\w*/g, "visit"], [/\bvår\w*\b/g, "our"], [/\bgör\b/g, "make"], [/\bläge\w*/g, "situation"],
  [/\bmin(a)?\b/g, "my"], [/\b(rösta\w*|omröstning\w*)/g, "vote"], [/\bbjud(a)? in\b/g, "invite"], [/\butesl\w*/g, "expel"], [/(?<=\s)övning\S*/g, "exercise"],
  [/\barmé(n|er|erna)?\b/g, "army"], [/\btrupp\w*/g, "troops"], [/\bflytta\w*/g, "move"], [/\bnärmare\b/g, "closer"], [/\bgräns(en|er)?\b/g, "border"],
  [/\bbyt(a)? namn på\b/g, "rename"], [/\bdöp om\b/g, "rename"], [/\bspion\w*/g, "spies"], [/\bsabot\w*/g, "sabotage"], [/\bbomba\w*/g, "bomb"],
  [/\bflyganfall\w*/g, "air strike"], [/\brekryter\w*/g, "recruit"], [/\bslå ihop\b/g, "merge"], [/\bdela upp\b/g, "split"], [/\bhuvudstad\w*/g, "capital"],
  [/\bfronten?\b/g, "front"], [/\bvitt? fred\b/g, "white peace"], [/\bdem\b|\bdom\b/g, "them"], [/\bdet landet\b/g, "that country"], [/\bigen\b/g, "again"],
  [/\bockså\b/g, "too"], [/\bsamma\b/g, "same"], [/\bdel av\b/g, "part of"], [/\bsjälvständig\w*/g, "independence"], [/\bvar är\b/g, "where are"],
  [/\bskapa\w*/g, "create"], [/\bbilda\w*/g, "form"], [/\bgrunda\w*/g, "found"], [/\bny(a|tt)?\b/g, "new"], [/\begen?\b|\beget\b/g, "own"], [/\bsom heter\b|\bkallad\b/g, "called"],
];

/** Vardagliga formuleringar → kanoniska order som tolkaren känner igen. */
const PHRASES: [RegExp, string][] = [
  [/\b(make|get|have)\b(.*?)\b(relations?|relationship|ties|friendship)\b(.*?)\b(better|stronger|closer|warmer|good|great|friendlier|friendly)\b/g, "improve $3 $2 $4"],
  [/\b(better|closer|stronger|warmer|good|friendlier|deeper) (relations?|relationship|ties)\b/g, "improve relations"],
  [/\b(be|become|make) friends\b|\bbefriend\b|\bwarm up to\b|\bget along\b|\bbuild bridges\b|\bmend\b|\bfix (our )?relations?/g, "improve relations"],
  [/\b(make|get)\b(.*?)\b(relations?|relationship|ties)\b(.*?)\b(worse|colder|bad)\b/g, "condemn $2 $4"],
  [/\b(punish|threaten|humiliate|insult|warn)\b/g, "condemn"],
  [/\b(send|supply|give|provide|deliver|ship)\b.{0,20}\b(weapons|arms|tanks|missiles|ammunition|military aid|military support|air defen[cs]e)\b/g, "arm"],
  [/\bmilitary aid\b|\barm\b/g, "arm"],
  [/\b(go on|launch|start|begin|order)( an?| the)? (counter-?)?offensive\b|\bcounter-?offensive\b|\b(attack|push|fight) harder\b|\ball-out (attack|assault|war)\b|\badvance\b/g, " offensive "],
  [/\bdig in\b|\bhold the line\b|\bfortify\b|\b(go|switch) (on the )?defensive\b|\bdefensive (posture|stance)\b/g, " defensive "],
  [/\bmobili[sz]\w*|\bconscript\w*|\bdraft\b|\bcall up (the )?reserv\w*/g, " mobilize "],
  [/\bseparatis\w*|\bsecession\w*|\bsecede\w*/g, " independence "],
];

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    let rowMin = prev[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
      rowMin = Math.min(rowMin, prev[j]);
    }
    if (rowMin > max) return max + 1;
  }
  return prev[b.length];
}
export const editDistance = lev;

const vocabSet = new Set(VOCAB);
/** Vanliga engelska ord som aldrig ska "rättas" (t.ex. place → peace). */
const COMMON = new Set(("place trace grace space state years there these those where other about their would could should which while after before " +
  "people money power world still plans takes makes gives lives loves moves forces force cases bases price prices piece pieces level levels " +
  "large small great think thing things start stop leader leaders level labor labour rates rate value values claim claims point points " +
  "march early later water order orders south north east west border borders treat treats train trains plane planes relax reach teach " +
  "allow allowed above below means meant ready steady party parties local vocal media press class glass stand hands lands grand brand " +
  "share shape stake stage scale sales tales tells sells spell spend spent least beast feast lease cease tease raise rise wise wide side tide").split(" "));
/** Rättar ett ord mot ordförrådet om det ligger nära (1 fel för 4–6 tecken, 2 fel för längre). */
export function correctWord(word: string, vocab: readonly string[] = VOCAB): string {
  if (word.length < 4 || vocabSet.has(word) || COMMON.has(word) || /\d/.test(word)) return word;
  const max = word.length <= 6 ? 1 : 2;
  let best = word, bd = max + 1;
  for (const v of vocab) {
    // Prefix ("improv" → "improve") räknas som träff.
    if (v.startsWith(word) && word.length >= 5 && v.length - word.length <= 3) return v;
    const d = lev(word, v, max);
    if (d < bd) { bd = d; best = v; }
  }
  return bd <= max ? best : word;
}

export function normalize(input: string): string {
  let s = " " + input.toLowerCase().replace(/[“”"’]/g, "'").replace(/\s+/g, " ").trim() + " ";
  for (const [re, to] of SV) s = s.replace(re, to);
  s = s.replace(/[\p{L}-]+/gu, (w) => correctWord(w));
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  return s.replace(/\s+/g, " ").trim();
}
