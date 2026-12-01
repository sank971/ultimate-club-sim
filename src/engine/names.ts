// Pools de prénoms / noms fictifs par nationalité et noms de clubs.

import type { RNG } from "./rng";
import { pick } from "./rng";

export const NATIONALITIES = [
  "France",
  "Angleterre",
  "Espagne",
  "Allemagne",
  "Italie",
  "Portugal",
  "Brésil",
  "Argentine",
] as const;

export type Nationality = (typeof NATIONALITIES)[number];

const FIRST_NAMES: Record<Nationality, string[]> = {
  France: [
    "Lucas", "Hugo", "Enzo", "Nathan", "Théo", "Jules", "Raphaël", "Louis",
    "Gabriel", "Mathis", "Rayan", "Ethan", "Noah", "Sacha", "Kylian", "Antoine",
    "Baptiste", "Clément", "Maxence", "Valentin", "Adrien", "Florian", "Rémy",
    "Sofiane", "Yassine", "Mehdi", "Ilyes", "Amine", "Nolan", "Timothée",
  ],
  Angleterre: [
    "Jack", "Harry", "Oliver", "Charlie", "George", "Alfie", "Freddie", "Archie",
    "Theo", "Joshua", "Daniel", "Callum", "Mason", "Reece", "Declan", "Jude",
    "Bukayo", "Phil", "Cole", "Levi", "Trent", "Marcus", "Aaron", "Kieran",
  ],
  Espagne: [
    "Alejandro", "Pablo", "Daniel", "Adrián", "Mario", "Sergio", "Iker", "Unai",
    "Mikel", "Gavi", "Pedri", "Nico", "Lamine", "Rodri", "Dani", "Marco",
    "Álvaro", "Iñigo", "Koke", "Brais", "Yeremy", "Oihan", "Take", "Martín",
  ],
  Allemagne: [
    "Leon", "Finn", "Paul", "Jonas", "Lukas", "Felix", "Maximilian", "Joshua",
    "Leroy", "Jamal", "Florian", "Kai", "Timo", "Niklas", "Julian", "Serge",
    "Emre", "Ilkay", "Antonio", "Robin", "Nico", "David", "Mats", "Manuel",
  ],
  Italie: [
    "Lorenzo", "Alessandro", "Andrea", "Matteo", "Federico", "Nicolò", "Marco",
    "Giacomo", "Sandro", "Manuel", "Gianluca", "Domenico", "Ciro", "Lorenzo",
    "Mateo", "Riccardo", "Samuele", "Tommaso", "Elia", "Gabriele", "Pietro",
  ],
  Portugal: [
    "João", "Bernardo", "Bruno", "Rúben", "Diogo", "Gonçalo", "Rafael", "Pedro",
    "André", "Francisco", "Tiago", "Miguel", "Nuno", "Ricardo", "Fábio",
    "Cristiano", "Renato", "Vitinha", "Danilo", "Nélson", "Matheus", "Afonso",
  ],
  Brésil: [
    "Gabriel", "Vinícius", "Rodrygo", "Endrick", "Lucas", "Matheus", "Pedro",
    "Raphinha", "Casemiro", "Bruno", "Marquinhos", "Éder", "Alex", "Danilo",
    "Richarlison", "Antony", "João", "Sávio", "Estêvão", "Igor", "Wesley",
  ],
  Argentine: [
    "Lionel", "Julián", "Enzo", "Alexis", "Lautaro", "Nicolás", "Thiago",
    "Rodrigo", "Leandro", "Gonzalo", "Paulo", "Ángel", "Emiliano", "Cristian",
    "Exequiel", "Facundo", "Máximo", "Valentín", "Claudio", "Santiago",
  ],
};

const LAST_NAMES: Record<Nationality, string[]> = {
  France: [
    "Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Simon", "Michel",
    "Lefebvre", "Leroy", "Roux", "David", "Bertrand", "Morel", "Fournier",
    "Girard", "Bonnet", "Dupont", "Lambert", "Fontaine", "Rousseau", "Vincent",
    "Muller", "Faure", "Andre", "Mercier", "Blanchard", "Guérin", "Chevalier",
    "Robin", "Marty", "Aubry", "Perrin", "Collet", "Marchand", "Baron",
  ],
  Angleterre: [
    "Smith", "Jones", "Taylor", "Brown", "Williams", "Wilson", "Johnson",
    "Davies", "Robinson", "Wright", "Thompson", "Walker", "White", "Hughes",
    "Edwards", "Green", "Hall", "Lewis", "Harris", "Clarke", "Palmer", "Bellingham",
    "Saka", "Foden", "Kane", "Sterling", "Stones", "Shaw", "Rice", "Mainoo",
  ],
  Espagne: [
    "García", "Fernández", "González", "Rodríguez", "López", "Martínez",
    "Sánchez", "Pérez", "Gómez", "Martín", "Jiménez", "Ruiz", "Hernández",
    "Díaz", "Moreno", "Muñoz", "Álvarez", "Romero", "Alonso", "Gutiérrez",
    "Navarro", "Torres", "Domínguez", "Vázquez", "Ramos", "Gil", "Serrano",
  ],
  Allemagne: [
    "Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner",
    "Becker", "Hoffmann", "Schulz", "Koch", "Bauer", "Richter", "Klein",
    "Wolf", "Neumann", "Schwarz", "Zimmermann", "Braun", "Krüger", "Hartmann",
    "Lange", "Schmitt", "Werner", "Musiala", "Wirtz", "Havertz", "Kimmich",
  ],
  Italie: [
    "Rossi", "Russo", "Ferrari", "Esposito", "Bianchi", "Romano", "Colombo",
    "Ricci", "Marino", "Greco", "Bruno", "Gallo", "Conti", "De Luca", "Mancini",
    "Costa", "Giordano", "Rizzo", "Lombardi", "Moretti", "Barbieri", "Fontana",
    "Santoro", "Mariani", "Rinaldi", "Caruso", "Ferrara", "Leone", "Longo",
  ],
  Portugal: [
    "Silva", "Santos", "Ferreira", "Pereira", "Oliveira", "Costa", "Rodrigues",
    "Martins", "Jesus", "Sousa", "Fernandes", "Gonçalves", "Gomes", "Lopes",
    "Marques", "Alves", "Almeida", "Ribeiro", "Pinto", "Carvalho", "Teixeira",
    "Moreira", "Correia", "Mendes", "Nunes", "Ramos", "Neves", "Dias", "Leão",
  ],
  Brésil: [
    "Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves",
    "Pereira", "Lima", "Gomes", "Costa", "Ribeiro", "Martins", "Carvalho",
    "Barbosa", "Rocha", "Dias", "Nascimento", "Andrade", "Araújo", "Farias",
    "Cardoso", "Teixeira", "Moraes", "Ramos", "Jesus", "Vinícius", "Paquetá",
  ],
  Argentine: [
    "González", "Rodríguez", "Fernández", "López", "Martínez", "Pérez",
    "Gómez", "Díaz", "Álvarez", "Romero", "Sosa", "Torres", "Ruiz", "Acosta",
    "Benítez", "Medina", "Herrera", "Aguirre", "Paredes", "Mac Allister",
    "Fernández", "Molino", "Otamendi", "Tagliafico", "Palacios", "Almada",
  ],
};

export function generatePlayerName(
  rng: RNG,
  nationality: Nationality,
): { firstName: string; lastName: string } {
  return {
    firstName: pick(rng, FIRST_NAMES[nationality]),
    lastName: pick(rng, LAST_NAMES[nationality]),
  };
}

// ---------- Clubs fictifs ----------

const CITY_NAMES = [
  "Valmont", "Portrêve", "Clairval", "Rochebrune", "Belfort", "Saint-Aurel",
  "Montcenis", "Valdoré", "Argental", "Louvigny", "Dracfort", "Solberg",
  "Varennes", "Hautefeuille", "Nérac-sur-Mer", "Bréval", "Cauteret", "Montdoré",
  "Azincourt", "Lavelanet", "Ferrières", "Granval", "Oissel", "Tournemine",
  // Villes supplémentaires : deux divisions de 16 clubs.
  "Corbières", "Ambrun", "Kerlouan", "Sablonne", "Mirabel", "Pontcarré",
  "Estrelle", "Givrac", "Lunéville-Haute", "Brocéliande", "Castelroc", "Vauclair",
  "Ombrevaux", "Penmarc'h", "Roquebelle", "Thionfort", "Ysernay", "Champlieu",
  "Aubrac", "Morvanne", "Saint-Ilyan", "Belleroche", "Quimperlé-Neuf", "Darnac",
];

const CLUB_SUFFIXES = [
  "FC", "United", "Athletic", "Olympique", "Sporting", "Rovers", "City",
  "Racing", "AC", "SC",
];

const CLUB_COLORS: [string, string][] = [
  ["#e11d48", "#0f172a"], // rouge / marine
  ["#0ea5e9", "#f8fafc"], // cyan / blanc
  ["#16a34a", "#fefce8"], // vert / crème
  ["#f59e0b", "#1c1917"], // ambre / noir
  ["#8b5cf6", "#f5f3ff"], // violet / lavande
  ["#f97316", "#082f49"], // orange / bleu nuit
  ["#14b8a6", "#042f2e"], // teal / vert foncé
  ["#e2e8f0", "#dc2626"], // blanc / rouge
  ["#334155", "#fbbf24"], // ardoise / jaune
  ["#be123c", "#fecdd3"], // carmin / rose pâle
  ["#2563eb", "#fde047"], // bleu / jaune
  ["#0d9488", "#fef3c7"], // teal / sable
  ["#7c3aed", "#fbbf24"], // violet / or
  ["#059669", "#111827"], // émeraude / anthracite
  ["#dc2626", "#fafaf9"], // rouge / blanc
  ["#0284c7", "#082f49"], // bleu ciel / nuit
  ["#65a30d", "#1a2e05"], // lime / vert très foncé
  ["#c026d3", "#fdf4ff"], // fuchsia / rose clair
  ["#ea580c", "#0c0a09"], // orange / noir
  ["#475569", "#a5f3fc"], // gris / cyan pâle
  ["#9f1239", "#fef2f2"], // bordeaux / blanc rosé
  ["#1d4ed8", "#dbeafe"], // bleu roi / bleu pâle
  ["#b45309", "#fffbeb"], // bronze / ivoire
  ["#0f766e", "#ccfbf1"], // pin / menthe
  ["#facc15", "#1e3a8a"], // jaune / bleu marine
  ["#4d7c0f", "#fef9c3"], // olive / paille
  ["#e879f9", "#3b0764"], // orchidée / aubergine
  ["#38bdf8", "#7f1d1d"], // azur / grenat
  ["#a16207", "#f0fdf4"], // moutarde / blanc
  ["#166534", "#fde68a"], // sapin / or pâle
  ["#f43f5e", "#f1f5f9"], // framboise / perle
  ["#1e293b", "#f97316"], // nuit / orange
  ["#57534e", "#fafaf9"], // taupe / blanc
  ["#0369a1", "#f59e0b"], // océan / ambre
];

export interface GeneratedClub {
  name: string;
  shortName: string;
  slug: string;
  primaryColor: string;
  secondaryColor: string;
}

/** Abréviation de 3 lettres unique parmi celles déjà prises. */
function uniqueShortName(city: string, taken: Set<string>): string {
  const letters = city
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase();
  const candidates = [letters.slice(0, 3)];
  for (let i = 2; i < letters.length; i++) candidates.push(letters[0]! + letters[1]! + letters[i]!);
  for (let i = 1; i < letters.length; i++) {
    candidates.push(letters[0]! + letters[i]! + letters.at(-1)!);
  }
  for (const c of candidates) {
    if (c.length === 3 && !taken.has(c)) return c;
  }
  let n = 2;
  while (taken.has(`${letters.slice(0, 2)}${n}`)) n++;
  return `${letters.slice(0, 2)}${n}`;
}

/**
 * Noms de clubs fictifs. `existing` (noms et abréviations déjà utilisés dans le
 * monde) évite les doublons quand une division est ajoutée à un monde existant.
 */
export function generateClubNames(
  rng: RNG,
  count: number,
  existing: { names: Iterable<string>; shortNames: Iterable<string> } = {
    names: [],
    shortNames: [],
  },
): GeneratedClub[] {
  const usedNames = [...existing.names];
  const cities = CITY_NAMES.filter((city) => !usedNames.some((n) => n.startsWith(`${city} `)));
  const suffixes = [...CLUB_SUFFIXES];
  const colors = [...CLUB_COLORS];
  const takenShort = new Set(existing.shortNames);
  const result: GeneratedClub[] = [];

  for (let i = 0; i < count && cities.length > 0; i++) {
    const cityIdx = Math.floor(rng() * cities.length);
    const city = cities.splice(cityIdx, 1)[0]!;
    const suffixIdx = Math.floor(rng() * suffixes.length);
    const suffix = suffixes.splice(suffixIdx, 1)[0] ?? "FC";
    // Les couleurs sont réutilisées si la palette est épuisée.
    if (colors.length === 0) colors.push(...CLUB_COLORS);
    const colorIdx = Math.floor(rng() * colors.length);
    const [primary, secondary] = colors.splice(colorIdx, 1)[0]!;

    const name = `${city} ${suffix}`;
    const shortName = uniqueShortName(city, takenShort);
    takenShort.add(shortName);
    result.push({
      name,
      shortName,
      slug: name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
      primaryColor: primary,
      secondaryColor: secondary,
    });
  }
  return result;
}
