import {
  cleanSubjects,
  coverSrc,
  editionPublisher,
  englishTitle,
  tidyTitle,
  isLatin,
  readableName,
  isDemoEmail,
  filledHoneypot,
  looksLikeBot,
  normalizeEmail,
  MIN_SIGNUP_MS,
  safeRedirect,
  stripMarkdown,
  validateEmail,
  tidySearchResults,
  workPath,
  catalogTitle,
  looksEnglish,
} from "./utils";

test("validateEmail returns false for non-emails", () => {
  expect(validateEmail(undefined)).toBe(false);
  expect(validateEmail(null)).toBe(false);
  expect(validateEmail("")).toBe(false);
  expect(validateEmail("not-an-email")).toBe(false);
  expect(validateEmail("n@")).toBe(false);
});

test("validateEmail returns true for emails", () => {
  expect(validateEmail("kody@example.com")).toBe(true);
});

describe("safeRedirect", () => {
  test("keeps paths on this site", () => {
    expect(safeRedirect("/books")).toBe("/books");
    expect(safeRedirect("/share/abc?x=1")).toBe("/share/abc?x=1");
  });

  test("refuses anything that could leave the site", () => {
    expect(safeRedirect("https://evil.example")).toBe("/");
    expect(safeRedirect("//evil.example")).toBe("/");
    expect(safeRedirect("books")).toBe("/");
    expect(safeRedirect(null, "/books")).toBe("/books");
    expect(safeRedirect(undefined)).toBe("/");
  });
});

test("isDemoEmail spots sandbox accounts only", () => {
  expect(isDemoEmail("you.1234@demo.stacks.invalid")).toBe(true);
  expect(isDemoEmail("reader@example.com")).toBe(false);
  expect(isDemoEmail("demo.stacks.invalid@example.com")).toBe(false);
});

test("coverSrc routes Open Library covers through the cache", () => {
  expect(
    coverSrc("https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg"),
  ).toBe("/covers/b/isbn/9780441172719-M.jpg");
  expect(coverSrc("https://example.com/cover.jpg")).toBe(
    "https://example.com/cover.jpg",
  );
});

test("coverSrc sizes a pasted cover like an Open Library one", () => {
  const large = `/covers/custom/${"a".repeat(40)}-L.jpg`;
  expect(coverSrc(large, "M")).toBe(`/covers/custom/${"a".repeat(40)}-M.jpg`);
  expect(coverSrc(large)).toBe(large);
  // Kept before sizes came in: only the one
  const old = `/covers/custom/${"a".repeat(40)}.jpg`;
  expect(coverSrc(old, "M")).toBe(old);
});

describe("cleanSubjects", () => {
  test("drops catalog codes, library labels and generic genres", () => {
    expect(
      cleanSubjects([
        "Fantasy",
        "nyt:combined-print-and-e-book-fiction=2020-10-04",
        "Accessible book",
        "Protected DAISY",
        "Fiction",
        "England -- Fiction",
        "Dune (Imaginary place)",
        "Labyrinths",
      ]),
    ).toEqual(["Fantasy", "Labyrinths"]);
  });

  test("drops what belongs to translations, not the book", () => {
    // Open Library's real list for What We Talk About When We Talk About Love
    const carver = [
      "Translations from American",
      "Korean Short stories",
      "American Short stories",
      "Translations into Korean",
      "Fiction",
      "Manners and customs",
      "Short stories",
      "American fiction (fictional works by one author)",
      "Chinese language materials",
    ];
    expect(cleanSubjects(carver)).toEqual([
      "American Short stories",
      "Manners and customs",
      "Short stories",
    ]);
    // The same, from the five stored on a book before this fix
    expect(
      cleanSubjects(
        "Translations from American, Korean Short stories, American Short stories, Translations into Korean, Manners and customs",
      ),
    ).toEqual(["American Short stories", "Manners and customs"]);
  });

  test("keeps the book's own language, and translation as a topic", () => {
    expect(
      cleanSubjects([
        "Translations into English",
        "Russian fiction",
        "Translation",
        "English fiction",
      ]),
    ).toEqual(["Russian fiction", "Translation", "English fiction"]);
  });

  test("keeps genre tags as plain topics", () => {
    expect(cleanSubjects(["genre:science_fiction"])).toEqual([
      "Science fiction",
    ]);
  });

  test("dedupes, capitalizes and stops at the limit", () => {
    expect(
      cleanSubjects([
        "science fiction",
        "Science-fiction",
        "ecology",
        "a",
        "b",
        "c",
        "d",
      ]),
    ).toEqual(["Science fiction", "Ecology", "A", "B", "C"]);
    expect(cleanSubjects(["one", "two", "three"], 2)).toEqual(["One", "Two"]);
  });

  test("accepts a stored comma-separated string or nothing", () => {
    expect(cleanSubjects("Fantasy, Mystery., Labyrinths")).toEqual([
      "Fantasy",
      "Mystery",
      "Labyrinths",
    ]);
    expect(cleanSubjects(null)).toEqual([]);
    expect(cleanSubjects(undefined)).toEqual([]);
  });
});

describe("stripMarkdown", () => {
  test("unwraps bold, italics and links", () => {
    expect(
      stripMarkdown(
        "**From the *New York Times* bestselling author of [Jonathan Strange](https://x.y)**, a novel.",
      ),
    ).toBe(
      "From the New York Times bestselling author of Jonathan Strange, a novel.",
    );
  });

  test("drops reference-style link footnotes", () => {
    expect(
      stripMarkdown("A novel ([source][1]).\n\n[1]: https://example.com"),
    ).toBe("A novel.");
  });

  test("leaves arithmetic and lone asterisks alone", () => {
    expect(stripMarkdown("5 * 3 stays.")).toBe("5 * 3 stays.");
  });

  test("collapses runs of blank lines", () => {
    expect(stripMarkdown("One.\r\n\n\n\nTwo.")).toBe("One.\n\nTwo.");
  });
});

test("editionPublisher takes the English edition's, minus catalog codes", () => {
  const edition = (publisher: string) => ({
    editions: { docs: [{ publisher: [publisher] }] },
  });
  expect(editionPublisher(edition("Collins"))).toBe("Collins");
  expect(editionPublisher(edition("#bVintage, #c2009."))).toBe("Vintage");
  expect(editionPublisher(edition("Picador, Pan Bks"))).toBe(
    "Picador, Pan Bks",
  );
  expect(editionPublisher({})).toBeNull();
});

test("isLatin tells the alphabet apart from other scripts", () => {
  expect(isLatin("Gabriel García Márquez")).toBe(true);
  expect(isLatin("Ngũgĩ wa Thiong'o")).toBe(true);
  expect(isLatin("村上春樹")).toBe(false);
  expect(isLatin("Харуки Мураками")).toBe(false);
});

test("readableName puts an author's name into English", () => {
  // Open Library's record for Haruki Murakami
  const murakami = {
    name: "村上春樹",
    personal_name: "Murakami, Haruki",
    alternate_names: [
      "春樹 村上",
      "HARUKI MURAKAMI",
      "Haruki MURAKAMI",
      "Murakami Haruki",
      "Haruki Murakami",
    ],
  };
  expect(readableName(murakami)).toBe("Haruki Murakami");
  // Without a personal name, the first plainly written form
  expect(readableName({ ...murakami, personal_name: null })).toBe(
    "Murakami Haruki",
  );
  expect(
    readableName({ name: "Susanna Clarke", personal_name: "Clarke, Susanna" }),
  ).toBe("Susanna Clarke");
  expect(readableName({ name: "莫言" })).toBe("莫言");
});

test("englishTitle uses the English edition's title only for a translation", () => {
  const english = (title: string) => ({ title, language: ["eng"] });
  expect(englishTitle("海辺のカフカ", english("Kafka on the Shore"))).toBe(
    "Kafka on the Shore",
  );
  expect(
    englishTitle(
      "Cien años de soledad",
      english("One Hundred Years of Solitude"),
    ),
  ).toBe("One Hundred Years of Solitude");
  expect(
    englishTitle("Sapiens", english("Sapiens: A Brief History of Humankind")),
  ).toBe("Sapiens");
  expect(
    englishTitle(
      "What We Talk About When We Talk About Love",
      english("What we talk about when we talk about love"),
    ),
  ).toBe("What We Talk About When We Talk About Love");
  expect(
    englishTitle("海辺のカフカ", {
      title: "Kafka am Strand",
      language: ["ger"],
    }),
  ).toBe("海辺のカフカ");
  expect(englishTitle("Piranesi", undefined)).toBe("Piranesi");
});

test("coverSrc can ask Open Library for a smaller size", () => {
  expect(
    coverSrc("https://covers.openlibrary.org/b/isbn/9780441172719-L.jpg", "M"),
  ).toBe("/covers/b/isbn/9780441172719-M.jpg");
  expect(coverSrc("https://example.com/cover.jpg", "M")).toBe(
    "https://example.com/cover.jpg",
  );
});

function signupForm(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

test("looksLikeBot passes a person who took their time", () => {
  const now = 1_000_000;
  const form = signupForm({
    website: "",
    renderedAt: String(now - MIN_SIGNUP_MS),
  });
  expect(looksLikeBot(form, now)).toBe(null);
});

test("looksLikeBot catches a filled honeypot", () => {
  const now = 1_000_000;
  const form = signupForm({ website: "http://spam.example", renderedAt: "1" });
  expect(looksLikeBot(form, now)).toBe("honeypot");
});

test("looksLikeBot catches forms sent too fast or without a timestamp", () => {
  const now = 1_000_000;
  expect(looksLikeBot(signupForm({ renderedAt: String(now - 500) }), now)).toBe(
    "too-fast",
  );
  expect(looksLikeBot(signupForm({}), now)).toBe("too-fast");
  expect(looksLikeBot(signupForm({ renderedAt: "soon" }), now)).toBe(
    "too-fast",
  );
});

describe("tidySearchResults", () => {
  const real = {
    title: "Atomic Habits",
    author_name: ["James Clear"],
    publisher: ["Avery"],
    edition_count: 42,
    cover_i: 1,
  };
  test("drops summaries, study guides, workbooks and copycat listings", () => {
    const docs = [
      real,
      {
        title: "Summary of Atomic Habits by James Clear",
        author_name: ["James C. Scott"],
        publisher: ["Independently Published"],
        edition_count: 1,
        cover_i: 2,
      },
      {
        title: "Companion Workbook : Atomic Habits",
        author_name: ["Julie Ann Price"],
        publisher: ["Independently Published"],
        edition_count: 1,
        cover_i: 3,
      },
      {
        title: "Atomic Habits Journal",
        author_name: ["Atomic Habit Journal"],
        publisher: ["Independently Published"],
        edition_count: 1,
      },
      {
        title: "Sapiens",
        author_name: ["Book Summary"],
        publisher: ["CreateSpace"],
        edition_count: 1,
        cover_i: 4,
      },
      {
        title: "Atomic Habits",
        author_name: ["Phil Graham"],
        publisher: ["Independently Published"],
        edition_count: 1,
      },
    ];
    expect(tidySearchResults(docs)).toEqual([real]);
  });
  test("keeps real books that share a word or a title, and puts box sets last", () => {
    const dune = {
      title: "Dune",
      author_name: ["Frank Herbert"],
      publisher: ["Berkley"],
      edition_count: 155,
      cover_i: 1,
    };
    const graphic = {
      title: "Dune",
      author_name: ["Brian Herbert"],
      publisher: ["Boom! Studios"],
      edition_count: 10,
      cover_i: 2,
    };
    const set = {
      title: "The Martian / Artemis / Project Hail Mary",
      author_name: ["Andy Weir"],
      publisher: ["Ballantine"],
      edition_count: 1,
      cover_i: 3,
    };
    const journal = {
      title: "The Journal of a Disappointed Man",
      author_name: ["W. N. P. Barbellion"],
      publisher: ["Chatto & Windus"],
      edition_count: 9,
      cover_i: 4,
    };
    expect(tidySearchResults([set, dune, graphic, journal])).toEqual([
      dune,
      graphic,
      journal,
      set,
    ]);
  });
});

test("books about a book, named in their titles, are dropped", () => {
  // Open Library's real results for "remains of the day"
  const doc = (title: string, author: string | null, edition_count: number, cover?: number, publisher?: string) => ({
    title,
    author_name: author ? [author] : undefined,
    edition_count,
    cover_i: cover,
    publisher: publisher ? [publisher] : undefined,
  });
  const real = doc("The Remains of the Day", "Kazuo Ishiguro", 87, 1, "Vintage");
  const translation = doc("Pitkän päivän ilta", "Kazuo Ishiguro", 1, undefined, "Tammi");
  const sameTitleElsewhere = doc("Remains of the Day", "John Kiriakou", 12, 9, "Rare Bird Books");
  const docs = [
    real,
    doc("Remains of the Day", "Kazuo Ishiguro", 1, 2, "Longman"),
    doc('"Remains of the Day", Kazuo Ishiguro', "Sarah Peters", 1, 3, "Longman"),
    doc("Kazuo Ishiguro's the Remains of the Day", "Adam Parkes", 2, undefined, "Bloomsbury Academic"),
    doc("Kazuo Ishiguro's The remains of the day", "Adam Parkes", 1, 4, "Continuum"),
    doc("remains of the Day", "John Mutunga", 1, undefined, "Smashwords"),
    doc("Remains of the Day", "Joby JOHN", 1, undefined, "Independently Published"),
    doc("The remains of the day k ishiguro", "Perrier", 1, 5, "Ellipses Marketing"),
    doc("The remains of the day de Kazuo Ishiguro", "Gallix/François", 1, 6, "Du Temps"),
    translation,
    sameTitleElsewhere,
  ];
  expect(tidySearchResults(docs)).toEqual([real, translation, sameTitleElsewhere]);
});

test("a book that only shares words with a famous one stays", () => {
  const lolita = { title: "Lolita", author_name: ["Vladimir Nabokov"], edition_count: 200, cover_i: 1 };
  const tehran = { title: "Reading Lolita in Tehran", author_name: ["Azar Nafisi"], edition_count: 60, cover_i: 2 };
  expect(tidySearchResults([lolita, tehran])).toEqual([lolita, tehran]);
});

describe("one row per book", () => {
  const gatsby = (title: string, edition_count: number, cover_i?: number, author = "F. Scott Fitzgerald") => ({
    title,
    author_name: [author],
    publisher: ["Scribner"],
    edition_count,
    cover_i,
  });
  test("listings of the same book collapse into the one with the most editions", () => {
    const real = gatsby("The Great Gatsby", 730, 1);
    const stray = gatsby("Great Gatsby", 3, 2);
    const another = gatsby("Great Gatsby", 1, 3, "Francis Scott Fitzgerald");
    const annotated = gatsby("The Great Gatsby: The Only Authorized Edition", 2, 4);
    // Ranked first by Open Library; the real one takes its place
    expect(tidySearchResults([stray, real, another, annotated])).toEqual([real]);
  });
  test("the same title by someone else stays its own book", () => {
    const fitzgerald = gatsby("The Great Gatsby", 730, 1);
    const play = gatsby("The Great Gatsby", 4, 2, "Simon Levy");
    const tender = gatsby("Tender Is the Night", 200, 3);
    expect(tidySearchResults([fitzgerald, play, tender])).toEqual([fitzgerald, play, tender]);
  });
});

test("editionPublisher wants the usual English edition, or none", () => {
  const edition = (publisher: string, language = "eng") => ({
    publisher: [publisher],
    language: [language],
  });
  const of = (...docs: { publisher: string[]; language: string[] }[]) =>
    editionPublisher({ editions: { docs } });
  // The print edition over the audiobook's and the large-print one's
  expect(
    of(
      edition("Audible Studios on Brilliance"),
      edition("Random House Large Print"),
      edition("Ballantine Books"),
    ),
  ).toBe("Ballantine Books");
  // Only a large-print edition: its imprint, minus the suffix
  expect(of(edition("Random House Large Print"))).toBe("Random House");
  // Only an audiobook, or only a translation: no publisher at all
  expect(of(edition("Blackstone Pub"))).toBeNull();
  expect(of(edition("Wydawnictwo Naukowe PWN", "pol"))).toBeNull();
});

test("normalizeEmail trims and lowercases", () => {
  expect(normalizeEmail("  Jane@Gmail.COM ")).toBe("jane@gmail.com");
});

test("a work key becomes the book's page; anything else, nothing", () => {
  expect(workPath("/works/OL45804W")).toBe("/works/OL45804W");
  expect(workPath("/books/OL7353617M")).toBeNull();
  expect(workPath("")).toBeNull();
  expect(workPath(null)).toBeNull();
  expect(workPath(undefined)).toBeNull();
});

test("filledHoneypot is only true when the hidden field has something in it", () => {
  expect(filledHoneypot(signupForm({}))).toBe(false);
  expect(filledHoneypot(signupForm({ website: "" }))).toBe(false);
  expect(filledHoneypot(signupForm({ website: "http://spam.example" }))).toBe(true);
});

test("an edition's title loses the author a library catalog wrote into it", () => {
  expect(tidyTitle("Flowers for Algernon [by] Daniel Keyes")).toBe("Flowers for Algernon");
  expect(tidyTitle("Beloved / by Toni Morrison")).toBe("Beloved");
  expect(tidyTitle("Beloved / Toni Morrison", "Toni Morrison")).toBe("Beloved");
  expect(tidyTitle("Carrie by Stephen King", "Stephen King")).toBe("Carrie");
  // A real "by" stays
  expect(tidyTitle("Stand by Me", "Stephen King")).toBe("Stand by Me");
  expect(tidyTitle("Death by Black Hole", "Neil deGrasse Tyson")).toBe("Death by Black Hole");
  expect(tidyTitle("Either/Or", "Søren Kierkegaard")).toBe("Either/Or");
  // And the English edition's title is the work's once tidied
  expect(
    englishTitle("Flowers for Algernon", { title: "Flowers for Algernon [by] Daniel Keyes", language: ["eng"] }),
  ).toBe("Flowers for Algernon");
});

test("the catalog keeps a work's own English title, not the edition a search matched", () => {
  expect(catalogTitle("The Parallel Bible", "The Devotional Bible for Dads")).toBe("The Parallel Bible");
  // In another language: the English edition's title is the one to keep
  expect(catalogTitle("Cien años de soledad", "One Hundred Years of Solitude")).toBe("One Hundred Years of Solitude");
  expect(catalogTitle("Le Petit Prince", "The Little Prince")).toBe("The Little Prince");
  expect(catalogTitle("ノルウェイの森", "Norwegian Wood")).toBe("Norwegian Wood");
  // Nothing else to go on
  expect(catalogTitle(undefined, "Piranesi")).toBe("Piranesi");
  expect(looksEnglish("The Remains of the Day")).toBe(true);
  expect(looksEnglish("Krieg und Frieden")).toBe(false);
});
