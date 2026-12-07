// Historically inspired kingdoms of Europe, spring 1450. First settlement is the capital.

export type Tincture = "gules" | "azure" | "or" | "argent" | "sable" | "vert" | "purpure" | "tenne";
export type Division = "plain" | "pale" | "fess" | "quarterly" | "bend" | "cross" | "saltire" | "chevron" | "bordure";
export type Charge = "none" | "lion" | "eagle" | "cross" | "star" | "crown" | "tower" | "fleur" | "sword" | "key" | "crescent" | "roundel";
export interface FlagDesign { div: Division; t1: Tincture; t2: Tincture; charge: Charge; tc: Tincture }
export type Personality = "aggressive" | "defensive" | "expansionist" | "diplomatic" | "cautious" | "mercantile";
export type SettlementKind = "city" | "town" | "castle";

export interface KingdomDef {
  id: string;
  name: string;
  ruler: string;
  color: string; // map colour
  flag: FlagDesign;
  personality: Personality;
  density: number; // population density factor
  wealth: number; // relative starting treasury factor
  settlements: [string, number, number, SettlementKind][];
}

export const TINCTURES: Record<Tincture, string> = {
  gules: "#a8322d", azure: "#2d4f8e", or: "#d2a536", argent: "#efe7d2",
  sable: "#2b2521", vert: "#3e6b3a", purpure: "#6a3d6b", tenne: "#b0642a",
};

const f = (div: Division, t1: Tincture, t2: Tincture, charge: Charge = "none", tc: Tincture = "or"): FlagDesign => ({ div, t1, t2, charge, tc });

export const KINGDOMS: KingdomDef[] = [
  { id: "england", name: "Kingdom of England", ruler: "Henry VI", color: "#b8453d", flag: f("plain", "gules", "gules", "lion", "or"), personality: "aggressive", density: 0.9, wealth: 1.1,
    settlements: [["London", -0.12, 51.5, "city"], ["York", -1.08, 53.96, "city"], ["Bristol", -2.59, 51.45, "town"], ["Norwich", 1.3, 52.63, "town"], ["Chester", -2.89, 53.19, "castle"], ["Caernarfon", -4.27, 53.14, "castle"], ["Calais", 1.86, 50.95, "castle"], ["Bordeaux", -0.58, 44.84, "city"], ["Dublin", -6.26, 53.35, "town"], ["Newcastle", -1.61, 54.97, "castle"]] },
  { id: "scotland", name: "Kingdom of Scotland", ruler: "James II", color: "#4f6fa8", flag: f("saltire", "azure", "argent"), personality: "defensive", density: 0.45, wealth: 0.6,
    settlements: [["Edinburgh", -3.19, 55.95, "city"], ["Stirling", -3.94, 56.12, "castle"], ["Aberdeen", -2.1, 57.15, "town"], ["Inverness", -4.22, 57.48, "castle"], ["Glasgow", -4.25, 55.86, "town"]] },
  { id: "ireland", name: "Gaelic Lords of Ireland", ruler: "Eoghan Ó Néill", color: "#4f8a55", flag: f("plain", "vert", "vert", "crown", "or"), personality: "defensive", density: 0.4, wealth: 0.4,
    settlements: [["Armagh", -6.65, 54.35, "town"], ["Galway", -9.05, 53.27, "town"], ["Limerick", -8.63, 52.66, "castle"], ["Cork", -8.47, 51.9, "town"]] },
  { id: "france", name: "Kingdom of France", ruler: "Charles VII", color: "#3f5fa6", flag: f("plain", "azure", "azure", "fleur", "or"), personality: "expansionist", density: 1.15, wealth: 1.3,
    settlements: [["Paris", 2.35, 48.85, "city"], ["Orléans", 1.9, 47.9, "town"], ["Lyon", 4.83, 45.76, "city"], ["Toulouse", 1.44, 43.6, "city"], ["Rouen", 1.1, 49.44, "city"], ["Bourges", 2.4, 47.08, "castle"], ["Poitiers", 0.34, 46.58, "town"], ["Reims", 4.03, 49.26, "town"], ["Montpellier", 3.88, 43.61, "town"], ["Clermont", 3.08, 45.78, "castle"], ["Limoges", 1.26, 45.83, "town"], ["Tours", 0.69, 47.39, "town"]] },
  { id: "brittany", name: "Duchy of Brittany", ruler: "Francis I", color: "#d9cfae", flag: f("plain", "argent", "argent", "crown", "sable"), personality: "cautious", density: 0.8, wealth: 0.7,
    settlements: [["Rennes", -1.68, 48.11, "city"], ["Nantes", -1.55, 47.22, "town"], ["Brest", -4.49, 48.39, "castle"]] },
  { id: "burgundy", name: "Burgundian State", ruler: "Philip the Good", color: "#8a4f8c", flag: f("saltire", "argent", "gules"), personality: "mercantile", density: 1.6, wealth: 1.6,
    settlements: [["Brussels", 4.35, 50.85, "city"], ["Dijon", 5.04, 47.32, "city"], ["Bruges", 3.22, 51.21, "city"], ["Ghent", 3.72, 51.05, "city"], ["Amsterdam", 4.9, 52.37, "town"], ["Antwerp", 4.4, 51.22, "town"], ["Besançon", 6.02, 47.24, "castle"], ["Luxembourg", 6.13, 49.61, "castle"], ["Arras", 2.78, 50.29, "town"], ["Utrecht", 5.12, 52.09, "town"]] },
  { id: "lorraine", name: "Duchy of Lorraine", ruler: "John II", color: "#c9a84c", flag: f("bend", "or", "gules"), personality: "cautious", density: 0.9, wealth: 0.6,
    settlements: [["Nancy", 6.18, 48.69, "city"], ["Metz", 6.18, 49.12, "town"]] },
  { id: "castile", name: "Crown of Castile", ruler: "John II", color: "#c9a13e", flag: f("quarterly", "gules", "argent", "tower", "or"), personality: "expansionist", density: 0.65, wealth: 1.1,
    settlements: [["Valladolid", -4.72, 41.65, "city"], ["Toledo", -4.02, 39.86, "city"], ["Burgos", -3.7, 42.34, "town"], ["Seville", -5.98, 37.39, "city"], ["Córdoba", -4.78, 37.88, "city"], ["Murcia", -1.13, 37.99, "town"], ["Santiago", -8.54, 42.88, "town"], ["León", -5.57, 42.6, "castle"], ["Badajoz", -6.97, 38.88, "castle"], ["Bilbao", -2.93, 43.26, "town"], ["Cuenca", -2.13, 40.07, "castle"]] },
  { id: "aragon", name: "Crown of Aragon", ruler: "Alfonso V", color: "#d4823a", flag: f("pale", "or", "gules"), personality: "mercantile", density: 0.75, wealth: 1.1,
    settlements: [["Zaragoza", -0.88, 41.65, "city"], ["Barcelona", 2.17, 41.39, "city"], ["Valencia", -0.38, 39.47, "city"], ["Palma", 2.65, 39.57, "town"], ["Palermo", 13.36, 38.12, "city"], ["Syracuse", 15.29, 37.07, "town"], ["Cagliari", 9.11, 39.22, "town"], ["Perpignan", 2.89, 42.7, "castle"], ["Lleida", 0.62, 41.62, "castle"]] },
  { id: "portugal", name: "Kingdom of Portugal", ruler: "Afonso V", color: "#4c8a7a", flag: f("bordure", "argent", "gules", "roundel", "azure"), personality: "mercantile", density: 0.7, wealth: 0.9,
    settlements: [["Lisbon", -9.14, 38.72, "city"], ["Porto", -8.61, 41.15, "town"], ["Coimbra", -8.43, 40.2, "castle"], ["Évora", -7.91, 38.57, "town"], ["Faro", -7.93, 37.02, "town"], ["Ceuta", -5.32, 35.89, "castle"]] },
  { id: "navarre", name: "Kingdom of Navarre", ruler: "John II", color: "#a33b52", flag: f("plain", "gules", "gules", "cross", "or"), personality: "cautious", density: 0.6, wealth: 0.5,
    settlements: [["Pamplona", -1.64, 42.81, "castle"]] },
  { id: "granada", name: "Emirate of Granada", ruler: "Muhammad IX", color: "#3f7c5a", flag: f("bend", "gules", "or", "none"), personality: "defensive", density: 1.0, wealth: 0.8,
    settlements: [["Granada", -3.6, 37.18, "city"], ["Málaga", -4.42, 36.72, "town"], ["Almería", -2.46, 36.84, "castle"]] },
  { id: "morocco", name: "Marinid Sultanate", ruler: "Abd al-Haqq II", color: "#b07a3c", flag: f("plain", "gules", "gules", "star", "vert"), personality: "defensive", density: 0.45, wealth: 0.6,
    settlements: [["Fez", -5.0, 34.03, "city"], ["Tangier", -5.81, 35.77, "town"], ["Taza", -4.0, 34.21, "castle"]] },
  { id: "tlemcen", name: "Zayyanid Tlemcen", ruler: "Abu al-Abbas", color: "#9e8a4e", flag: f("fess", "or", "vert", "crescent", "argent"), personality: "cautious", density: 0.35, wealth: 0.5,
    settlements: [["Tlemcen", -1.32, 34.88, "city"], ["Oran", -0.64, 35.7, "town"], ["Algiers", 3.06, 36.75, "town"]] },
  { id: "hafsid", name: "Hafsid Sultanate", ruler: "Abu Amr Uthman", color: "#a66b3f", flag: f("plain", "or", "or", "crescent", "gules"), personality: "mercantile", density: 0.4, wealth: 0.7,
    settlements: [["Tunis", 10.18, 36.8, "city"], ["Constantine", 6.61, 36.36, "castle"], ["Béjaïa", 5.08, 36.75, "town"], ["Kairouan", 10.1, 35.68, "town"]] },
  { id: "austria", name: "Archduchy of Austria", ruler: "Frederick III", color: "#c9c2b2", flag: f("fess", "gules", "argent"), personality: "diplomatic", density: 0.8, wealth: 1.0,
    settlements: [["Vienna", 16.37, 48.21, "city"], ["Graz", 15.44, 47.07, "town"], ["Linz", 14.29, 48.31, "town"], ["Innsbruck", 11.4, 47.27, "castle"], ["Ljubljana", 14.5, 46.05, "town"], ["Klagenfurt", 14.31, 46.62, "castle"]] },
  { id: "bavaria", name: "Duchy of Bavaria", ruler: "Albert III", color: "#6f9bc9", flag: f("bend", "azure", "argent"), personality: "cautious", density: 0.9, wealth: 0.8,
    settlements: [["Munich", 11.58, 48.14, "city"], ["Regensburg", 12.1, 49.01, "town"], ["Landshut", 12.15, 48.54, "castle"], ["Nuremberg", 11.08, 49.45, "city"], ["Augsburg", 10.9, 48.37, "city"]] },
  { id: "saxony", name: "Electorate of Saxony", ruler: "Frederick II", color: "#6c8f4a", flag: f("fess", "sable", "or", "crown", "vert"), personality: "defensive", density: 0.9, wealth: 0.8,
    settlements: [["Dresden", 13.74, 51.05, "city"], ["Leipzig", 12.37, 51.34, "town"], ["Erfurt", 11.03, 50.98, "town"], ["Wittenberg", 12.65, 51.87, "castle"]] },
  { id: "brandenburg", name: "Margraviate of Brandenburg", ruler: "Frederick II", color: "#7a6a5a", flag: f("plain", "argent", "argent", "eagle", "gules"), personality: "aggressive", density: 0.55, wealth: 0.6,
    settlements: [["Berlin", 13.4, 52.52, "town"], ["Frankfurt an der Oder", 14.55, 52.35, "town"], ["Magdeburg", 11.63, 52.13, "city"], ["Stendal", 11.86, 52.6, "castle"]] },
  { id: "pomerania", name: "Duchy of Pomerania", ruler: "Wartislaw IX", color: "#9a7c5c", flag: f("plain", "argent", "argent", "eagle", "gules"), personality: "cautious", density: 0.45, wealth: 0.5,
    settlements: [["Stettin", 14.55, 53.43, "city"], ["Stolp", 16.98, 54.46, "castle"], ["Stralsund", 13.09, 54.31, "town"]] },
  { id: "hansa", name: "Hanseatic League", ruler: "Council of Lübeck", color: "#a35a5a", flag: f("fess", "argent", "gules"), personality: "mercantile", density: 1.1, wealth: 1.5,
    settlements: [["Lübeck", 10.69, 53.87, "city"], ["Hamburg", 9.99, 53.55, "city"], ["Bremen", 8.8, 53.08, "city"], ["Rostock", 12.1, 54.09, "town"]] },
  { id: "brunswick", name: "Duchy of Brunswick", ruler: "William I", color: "#b39b4f", flag: f("plain", "gules", "gules", "lion", "or"), personality: "defensive", density: 0.8, wealth: 0.6,
    settlements: [["Brunswick", 10.52, 52.27, "city"], ["Lüneburg", 10.41, 53.25, "town"], ["Hanover", 9.73, 52.37, "town"], ["Münster", 7.63, 51.96, "town"]] },
  { id: "hesse", name: "Landgraviate of Hesse", ruler: "Louis I", color: "#5c87a8", flag: f("plain", "azure", "azure", "lion", "argent"), personality: "cautious", density: 0.8, wealth: 0.5,
    settlements: [["Kassel", 9.48, 51.31, "city"], ["Marburg", 8.77, 50.8, "castle"]] },
  { id: "palatinate", name: "Rhenish Palatinate", ruler: "Frederick I", color: "#5b5f8f", flag: f("quarterly", "sable", "azure", "lion", "or"), personality: "expansionist", density: 1.1, wealth: 0.9,
    settlements: [["Heidelberg", 8.69, 49.4, "city"], ["Cologne", 6.96, 50.94, "city"], ["Mainz", 8.27, 50.0, "town"], ["Frankfurt", 8.68, 50.11, "city"], ["Stuttgart", 9.18, 48.78, "town"], ["Strasbourg", 7.75, 48.58, "city"], ["Trier", 6.64, 49.75, "castle"]] },
  { id: "bohemia", name: "Kingdom of Bohemia", ruler: "Ladislaus the Posthumous", color: "#c2c2c8", flag: f("plain", "gules", "gules", "lion", "argent"), personality: "defensive", density: 0.85, wealth: 0.9,
    settlements: [["Prague", 14.42, 50.08, "city"], ["Brno", 16.61, 49.2, "town"], ["Olomouc", 17.25, 49.59, "castle"], ["Breslau", 17.04, 51.11, "city"], ["Plzeň", 13.38, 49.75, "town"]] },
  { id: "swiss", name: "Swiss Confederation", ruler: "Federal Diet", color: "#c4453f", flag: f("plain", "gules", "gules", "cross", "argent"), personality: "defensive", density: 0.6, wealth: 0.6,
    settlements: [["Bern", 7.45, 46.95, "city"], ["Zürich", 8.54, 47.38, "city"], ["Lucerne", 8.31, 47.05, "castle"], ["Basel", 7.59, 47.56, "town"]] },
  { id: "savoy", name: "Duchy of Savoy", ruler: "Louis I", color: "#9c4040", flag: f("plain", "gules", "gules", "cross", "argent"), personality: "diplomatic", density: 0.7, wealth: 0.6,
    settlements: [["Chambéry", 5.92, 45.57, "castle"], ["Turin", 7.69, 45.07, "city"], ["Geneva", 6.14, 46.2, "town"], ["Nice", 7.27, 43.7, "town"]] },
  { id: "milan", name: "Duchy of Milan", ruler: "Francesco Sforza", color: "#6e9a6a", flag: f("quarterly", "or", "argent", "eagle", "sable"), personality: "aggressive", density: 1.6, wealth: 1.2,
    settlements: [["Milan", 9.19, 45.46, "city"], ["Pavia", 9.16, 45.19, "town"], ["Parma", 10.33, 44.8, "town"], ["Cremona", 10.02, 45.13, "castle"], ["Como", 9.08, 45.81, "town"]] },
  { id: "genoa", name: "Republic of Genoa", ruler: "Doge Pietro di Campofregoso", color: "#c8b69a", flag: f("cross", "argent", "gules"), personality: "mercantile", density: 1.2, wealth: 1.2,
    settlements: [["Genoa", 8.93, 44.41, "city"], ["Bastia", 9.45, 42.7, "town"], ["Kaffa", 35.38, 45.03, "town"], ["Famagusta", 33.94, 35.12, "castle"]] },
  { id: "venice", name: "Republic of Venice", ruler: "Doge Francesco Foscari", color: "#3f8c8a", flag: f("plain", "gules", "gules", "lion", "or"), personality: "mercantile", density: 1.5, wealth: 1.8,
    settlements: [["Venice", 12.33, 45.44, "city"], ["Padua", 11.88, 45.41, "city"], ["Verona", 10.99, 45.44, "city"], ["Bergamo", 9.67, 45.7, "castle"], ["Zara", 15.23, 44.12, "town"], ["Split", 16.44, 43.51, "town"], ["Corfu", 19.92, 39.62, "castle"], ["Candia", 25.13, 35.34, "town"], ["Durazzo", 19.45, 41.32, "castle"], ["Tana", 39.42, 47.11, "castle"]] },
  { id: "florence", name: "Republic of Florence", ruler: "Cosimo de' Medici", color: "#a85f7c", flag: f("plain", "argent", "argent", "fleur", "gules"), personality: "mercantile", density: 1.4, wealth: 1.4,
    settlements: [["Florence", 11.25, 43.77, "city"], ["Pisa", 10.4, 43.72, "town"], ["Siena", 11.33, 43.32, "town"], ["Arezzo", 11.88, 43.46, "castle"]] },
  { id: "papal", name: "Papal States", ruler: "Pope Nicholas V", color: "#e0d18a", flag: f("plain", "or", "or", "key", "argent"), personality: "diplomatic", density: 1.0, wealth: 1.1,
    settlements: [["Rome", 12.48, 41.9, "city"], ["Bologna", 11.34, 44.49, "city"], ["Perugia", 12.39, 43.11, "town"], ["Ancona", 13.52, 43.62, "town"], ["Ferrara", 11.62, 44.84, "town"]] },
  { id: "naples", name: "Kingdom of Naples", ruler: "Alfonso the Magnanimous", color: "#d1a46b", flag: f("pale", "or", "azure", "fleur", "or"), personality: "expansionist", density: 1.0, wealth: 1.0,
    settlements: [["Naples", 14.27, 40.85, "city"], ["Bari", 16.87, 41.12, "town"], ["L'Aquila", 13.4, 42.35, "castle"], ["Reggio", 15.65, 38.11, "town"], ["Taranto", 17.24, 40.47, "town"], ["Cosenza", 16.25, 39.3, "castle"]] },
  { id: "denmark", name: "Kingdom of Denmark-Norway", ruler: "Christian I", color: "#b9524a", flag: f("cross", "gules", "argent"), personality: "expansionist", density: 0.55, wealth: 0.9,
    settlements: [["Copenhagen", 12.57, 55.68, "city"], ["Aarhus", 10.2, 56.16, "town"], ["Odense", 10.39, 55.4, "town"], ["Lund", 13.19, 55.7, "town"], ["Schleswig", 9.57, 54.52, "castle"], ["Bergen", 5.32, 60.39, "city"], ["Oslo", 10.75, 59.91, "town"], ["Visby", 18.29, 57.64, "castle"]] },
  { id: "sweden", name: "Kingdom of Sweden", ruler: "Charles VIII Knutsson", color: "#4c78b0", flag: f("cross", "azure", "or"), personality: "defensive", density: 0.35, wealth: 0.7,
    settlements: [["Stockholm", 18.07, 59.33, "city"], ["Uppsala", 17.64, 59.86, "town"], ["Kalmar", 16.36, 56.66, "castle"], ["Turku", 22.27, 60.45, "town"], ["Viborg", 28.75, 60.71, "castle"], ["Örebro", 15.21, 59.27, "town"], ["Jönköping", 14.16, 57.78, "town"], ["Gävle", 17.14, 60.67, "town"]] },
  { id: "teutonic", name: "Teutonic Order", ruler: "Grand Master Ludwig von Erlichshausen", color: "#d8d4c4", flag: f("plain", "argent", "argent", "cross", "sable"), personality: "aggressive", density: 0.5, wealth: 1.0,
    settlements: [["Marienburg", 19.03, 54.04, "castle"], ["Königsberg", 20.51, 54.71, "city"], ["Danzig", 18.65, 54.35, "city"], ["Thorn", 18.6, 53.01, "town"], ["Riga", 24.11, 56.95, "city"], ["Reval", 24.75, 59.44, "town"], ["Dorpat", 26.72, 58.38, "castle"], ["Memel", 21.13, 55.71, "castle"]] },
  { id: "poland", name: "Kingdom of Poland", ruler: "Casimir IV", color: "#c95a6a", flag: f("plain", "gules", "gules", "eagle", "argent"), personality: "expansionist", density: 0.6, wealth: 0.9,
    settlements: [["Kraków", 19.94, 50.06, "city"], ["Poznań", 16.93, 52.41, "city"], ["Warsaw", 21.01, 52.23, "town"], ["Lwów", 24.03, 49.84, "city"], ["Lublin", 22.57, 51.25, "town"], ["Kamieniec", 26.58, 48.68, "castle"], ["Płock", 19.7, 52.55, "castle"], ["Sandomierz", 21.75, 50.68, "town"]] },
  { id: "lithuania", name: "Grand Duchy of Lithuania", ruler: "Casimir Jagiellon", color: "#8c9a4c", flag: f("plain", "gules", "gules", "sword", "argent"), personality: "expansionist", density: 0.3, wealth: 0.8,
    settlements: [["Vilnius", 25.28, 54.69, "city"], ["Kaunas", 23.9, 54.9, "castle"], ["Grodno", 23.83, 53.68, "castle"], ["Minsk", 27.56, 53.9, "town"], ["Polotsk", 28.8, 55.49, "town"], ["Vitebsk", 30.2, 55.19, "town"], ["Smolensk", 32.05, 54.78, "city"], ["Kiev", 30.52, 50.45, "city"], ["Chernigov", 31.3, 51.49, "town"], ["Lutsk", 25.33, 50.75, "castle"], ["Bryansk", 34.36, 53.25, "town"], ["Brest", 23.7, 52.1, "castle"], ["Cherkasy", 32.06, 49.44, "castle"]] },
  { id: "novgorod", name: "Novgorod Republic", ruler: "Archbishop Euthymius II", color: "#7d8fa3", flag: f("plain", "azure", "azure", "tower", "argent"), personality: "mercantile", density: 0.2, wealth: 0.9,
    settlements: [["Novgorod", 31.27, 58.52, "city"], ["Pskov", 28.33, 57.82, "city"], ["Ladoga", 32.3, 60.0, "castle"], ["Staraya Russa", 31.36, 57.99, "town"], ["Torzhok", 34.96, 57.04, "town"]] },
  { id: "muscovy", name: "Grand Duchy of Moscow", ruler: "Vasily II", color: "#9b5a3c", flag: f("plain", "gules", "gules", "eagle", "or"), personality: "expansionist", density: 0.3, wealth: 0.8,
    settlements: [["Moscow", 37.62, 55.75, "city"], ["Tver", 35.9, 56.86, "city"], ["Vladimir", 40.4, 56.13, "town"], ["Ryazan", 39.74, 54.63, "town"], ["Yaroslavl", 39.87, 57.63, "town"], ["Tula", 37.62, 54.19, "castle"], ["Kaluga", 36.27, 54.51, "castle"], ["Vologda", 39.9, 59.22, "town"], ["Kostroma", 40.93, 57.77, "town"]] },
  { id: "crimea", name: "Crimean Khanate", ruler: "Hacı I Giray", color: "#b59d5e", flag: f("plain", "azure", "azure", "crescent", "or"), personality: "aggressive", density: 0.12, wealth: 0.5,
    settlements: [["Qırq Yer", 33.86, 44.75, "castle"], ["Perekop", 33.8, 46.15, "castle"], ["Özü", 31.5, 46.62, "town"], ["Solkhat", 35.1, 45.04, "town"]] },
  { id: "horde", name: "Great Horde", ruler: "Küchük Muhammad", color: "#a88a5a", flag: f("plain", "or", "or", "crescent", "sable"), personality: "aggressive", density: 0.06, wealth: 0.4,
    settlements: [["Saray Camp", 41.4, 48.9, "town"], ["Don Camp", 40.0, 50.2, "town"], ["Azov Steppe", 37.2, 47.6, "town"]] },
  { id: "hungary", name: "Kingdom of Hungary", ruler: "Regent John Hunyadi", color: "#6a8a3c", flag: f("fess", "gules", "argent", "cross", "argent"), personality: "defensive", density: 0.6, wealth: 1.0,
    settlements: [["Buda", 19.04, 47.5, "city"], ["Pressburg", 17.11, 48.14, "town"], ["Pécs", 18.23, 46.07, "town"], ["Temesvár", 21.23, 45.75, "castle"], ["Kassa", 21.26, 48.72, "town"], ["Kolozsvár", 23.59, 46.77, "town"], ["Zagreb", 15.98, 45.81, "town"], ["Belgrade", 20.46, 44.82, "castle"], ["Szeged", 20.15, 46.25, "town"], ["Brassó", 25.59, 45.65, "castle"]] },
  { id: "serbia", name: "Serbian Despotate", ruler: "Đurađ Branković", color: "#a6584a", flag: f("plain", "gules", "gules", "eagle", "argent"), personality: "cautious", density: 0.45, wealth: 0.6,
    settlements: [["Smederevo", 20.93, 44.66, "castle"], ["Novo Brdo", 21.43, 42.6, "town"], ["Kruševac", 21.33, 43.58, "town"]] },
  { id: "bosnia", name: "Kingdom of Bosnia", ruler: "Stjepan Tomaš", color: "#5b7fa0", flag: f("bend", "azure", "argent", "fleur", "or"), personality: "cautious", density: 0.4, wealth: 0.5,
    settlements: [["Jajce", 17.27, 44.34, "castle"], ["Vrhbosna", 18.41, 43.86, "town"], ["Ragusa", 18.09, 42.65, "town"]] },
  { id: "albania", name: "League of Lezhë", ruler: "Gjergj Kastrioti Skanderbeg", color: "#8e3a3a", flag: f("plain", "gules", "gules", "eagle", "sable"), personality: "defensive", density: 0.4, wealth: 0.4,
    settlements: [["Krujë", 19.79, 41.51, "castle"], ["Dibra", 20.5, 41.6, "castle"]] },
  { id: "wallachia", name: "Principality of Wallachia", ruler: "Vladislav II", color: "#4f7c9c", flag: f("plain", "azure", "azure", "eagle", "or"), personality: "defensive", density: 0.35, wealth: 0.5,
    settlements: [["Târgoviște", 25.46, 44.93, "castle"], ["Bucharest", 26.1, 44.43, "town"], ["Craiova", 23.8, 44.32, "town"]] },
  { id: "moldavia", name: "Principality of Moldavia", ruler: "Bogdan II", color: "#a07a4f", flag: f("plain", "gules", "gules", "star", "or"), personality: "defensive", density: 0.3, wealth: 0.5,
    settlements: [["Suceava", 26.25, 47.65, "castle"], ["Iași", 27.6, 47.16, "town"], ["Cetatea Albă", 30.35, 46.2, "castle"], ["Chilia", 29.27, 45.42, "town"]] },
  { id: "byzantium", name: "Eastern Roman Empire", ruler: "Constantine XI", color: "#7a4d8c", flag: f("plain", "purpure", "purpure", "eagle", "or"), personality: "diplomatic", density: 0.8, wealth: 0.8,
    settlements: [["Constantinople", 28.98, 41.01, "city"], ["Mistra", 22.37, 37.07, "castle"], ["Selymbria", 28.25, 41.08, "castle"], ["Mesembria", 27.73, 42.66, "town"]] },
  { id: "trebizond", name: "Empire of Trebizond", ruler: "John IV", color: "#a35f8e", flag: f("plain", "gules", "gules", "eagle", "or"), personality: "diplomatic", density: 0.5, wealth: 0.6,
    settlements: [["Trebizond", 39.72, 41.0, "city"], ["Kerasous", 38.39, 40.91, "castle"]] },
  { id: "ottoman", name: "Ottoman Sultanate", ruler: "Murad II", color: "#3f7d47", flag: f("plain", "gules", "gules", "crescent", "argent"), personality: "expansionist", density: 0.6, wealth: 1.4,
    settlements: [["Edirne", 26.56, 41.68, "city"], ["Bursa", 29.06, 40.18, "city"], ["Gallipoli", 26.67, 40.41, "castle"], ["Sofia", 23.32, 42.7, "town"], ["Thessaloniki", 22.94, 40.64, "city"], ["Philippopolis", 24.75, 42.15, "town"], ["Skopje", 21.43, 42.0, "town"], ["Ankara", 32.86, 39.93, "city"], ["Smyrna", 27.14, 38.42, "town"], ["Athens", 23.73, 37.98, "town"], ["Nicopolis", 24.9, 43.7, "castle"], ["Varna", 27.91, 43.21, "town"], ["Niš", 21.9, 43.32, "castle"], ["Larissa", 22.42, 39.64, "town"], ["Sinop", 35.15, 42.03, "town"], ["Amasya", 35.83, 40.65, "castle"]] },
  { id: "karaman", name: "Beylik of Karaman", ruler: "İbrahim Bey", color: "#8d7a3f", flag: f("plain", "vert", "vert", "star", "or"), personality: "aggressive", density: 0.45, wealth: 0.6,
    settlements: [["Konya", 32.48, 37.87, "city"], ["Karaman", 33.21, 37.18, "castle"], ["Alanya", 32.0, 36.54, "town"], ["Antalya", 30.71, 36.89, "town"]] },
  { id: "mamluk", name: "Mamluk Sultanate", ruler: "Sultan Jaqmaq", color: "#c7a34f", flag: f("plain", "or", "or", "crescent", "argent"), personality: "cautious", density: 0.6, wealth: 1.2,
    settlements: [["Aleppo", 37.16, 36.2, "city"], ["Antioch", 36.16, 36.2, "town"], ["Tripoli", 35.85, 34.43, "town"], ["Elbistan", 37.2, 38.2, "castle"]] },
  { id: "aqqoyunlu", name: "Aq Qoyunlu", ruler: "Jahangir Bey", color: "#9a8f7a", flag: f("plain", "argent", "argent", "crescent", "sable"), personality: "aggressive", density: 0.3, wealth: 0.6,
    settlements: [["Diyarbakır", 40.2, 37.9, "city"], ["Erzincan", 39.5, 39.75, "town"], ["Erzurum", 41.27, 39.9, "castle"]] },
  { id: "cyprus", name: "Kingdom of Cyprus", ruler: "John II of Lusignan", color: "#c9a8a8", flag: f("quarterly", "argent", "or", "lion", "gules"), personality: "diplomatic", density: 0.6, wealth: 0.6,
    settlements: [["Nicosia", 33.36, 35.17, "city"]] },
];

export const PERSONALITY_LABEL: Record<Personality, string> = {
  aggressive: "Aggressive", defensive: "Defensive", expansionist: "Expansionist",
  diplomatic: "Diplomatic", cautious: "Cautious", mercantile: "Mercantile",
};
