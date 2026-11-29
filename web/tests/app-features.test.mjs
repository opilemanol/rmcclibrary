import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);

async function loadTypeScriptModule(relativePath, dependencies = {}) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  const moduleRequire = (specifier) => dependencies[specifier] ?? require(specifier);
  new Function("exports", "require", "module", compiled)(loaded.exports, moduleRequire, loaded);
  return loaded.exports;
}

test("daily calendar preserves 365 entries in leap years", async () => {
  const { dayOfYear, devotionalDay } = await loadTypeScriptModule("../src/lib/date-manager.ts");
  assert.equal(devotionalDay(new Date(2026, 0, 1)), 1);
  assert.equal(devotionalDay(new Date(2026, 11, 31)), 365);
  assert.equal(devotionalDay(new Date(2024, 1, 28)), 59);
  assert.equal(devotionalDay(new Date(2024, 1, 29)), 59);
  assert.equal(devotionalDay(new Date(2024, 2, 1)), 60);
  assert.equal(dayOfYear(new Date(2024, 11, 31)), 366);
});

test("programme weeks follow the configured start date and week boundary", async () => {
  const { programmeWeek } = await loadTypeScriptModule("../src/lib/date-manager.ts");
  assert.equal(programmeWeek(new Date(2026, 0, 4), "2026-01-04", 0), 1);
  assert.equal(programmeWeek(new Date(2026, 0, 10), "2026-01-04", 0), 1);
  assert.equal(programmeWeek(new Date(2026, 0, 11), "2026-01-04", 0), 2);
  assert.equal(programmeWeek(new Date(2026, 0, 3), "2026-01-04", 0), 1);
  assert.equal(programmeWeek(new Date(2026, 11, 31), "2026-01-04", 0), 52);
});

test("scheduled content requires an exact day or week match", async () => {
  const { getScheduledContent } = await loadTypeScriptModule("../src/lib/content-selection.ts");
  const items = [{ id: "current", day: 312, week: 45 }, { id: "later", day: 320, week: 46 }];
  assert.equal(getScheduledContent(items, "day", 312).id, "current");
  assert.equal(getScheduledContent(items, "week", 45).id, "current");
  assert.equal(getScheduledContent(items, "day", 313), undefined);
  assert.equal(getScheduledContent(items, "week", 47), undefined);
});

test("scheduled content falls back to the nearest available prior entry", async () => {
  const { getAvailableScheduledContent } = await loadTypeScriptModule("../src/lib/content-selection.ts");
  const items = [{ id: "early", day: 2 }, { id: "recent", day: 8 }, { id: "later", day: 12 }];
  assert.equal(getAvailableScheduledContent(items, "day", 10).id, "recent");
  assert.equal(getAvailableScheduledContent(items, "day", 1).id, "early");
});

test("shared content is sectioned and ends with the Play Store link", async () => {
  const { appendPlayStoreLink, formatContentShare, PLAY_STORE_URL } = await loadTypeScriptModule("../src/lib/share-format.ts");
  const text = formatContentShare("Bible Study", {
    id: "bs-045", week: 45, title: "A Faithful Witness", contentStatus: "provided",
    scripture: "Matthew 5:13-16", studyOutline: [{ heading: "Read", explanation: "Serve with integrity.", questions: ["Where can you help?"] }],
  });
  const shared = appendPlayStoreLink(text);
  assert.ok(shared.includes("Bible Study\n\nWeek 45 of 52\n\nA Faithful Witness"));
  assert.ok(shared.includes("Scripture:\nMatthew 5:13-16"));
  assert.ok(shared.includes("Study Outline:\n- Heading: Read\nExplanation: Serve with integrity."));
  assert.ok(shared.endsWith(PLAY_STORE_URL));
  assert.equal(appendPlayStoreLink(shared), shared);
  assert.ok(!shared.includes("contentStatus"));
});

test("family devotional sharing preserves every family devotional section", async () => {
  const { formatContentShare } = await loadTypeScriptModule("../src/lib/share-format.ts");
  const devotionalMessage = "A complete family devotional message that must not be truncated.";
  const text = formatContentShare("Family Devotional", {
    id: "fd-001",
    day: 1,
    title: "Godly Families",
    scripture: "Matthew 6:33",
    memoryVerse: "Matthew 6:33",
    openingPrayer: "Open prayer",
    introduction: "Full introduction",
    devotionalMessage,
    familyDiscussion: ["Question one", "Question two"],
    familyActivity: "Full activity",
    lifeApplication: "Full application",
    closingPrayer: "Closing prayer",
  });

  assert.ok(text.includes(devotionalMessage));
  assert.ok(text.includes("Opening Prayer:\nOpen prayer"));
  assert.ok(text.includes("Family Discussion:\n- Question one\n- Question two"));
  assert.ok(text.includes("Closing Prayer:\nClosing prayer"));
});

test("library validator rejects mismatched or malformed records", async () => {
  const { validateLibraryData } = await loadTypeScriptModule("../src/lib/content-validator.ts");
  const lesson = {
    id: "ss-001", week: 1, title: "Lesson", scripture: "John 3:16", memoryVerse: "John 3:16",
    lessonContent: "Placeholder", discussionQuestions: [],
  };
  const valid = { libraryId: "sunday-school", libraryName: "Sunday School", totalWeeks: 52, lessons: Array.from({ length: 52 }, (_, index) => ({ ...lesson, id: `ss-${index + 1}` })) };
  assert.equal(validateLibraryData(valid, "sunday-school", "Sunday School", "lessons"), valid);
  const sparse = { ...valid, lessons: [{ ...lesson, week: 45 }] };
  assert.equal(validateLibraryData(sparse, "sunday-school", "Sunday School", "lessons"), sparse);
  assert.throws(() => validateLibraryData(valid, "bible-study", "Bible Study", "studies"));
  assert.throws(() => validateLibraryData({ ...valid, lessons: [{ id: "ss-001", title: "Only a title" }] }, "sunday-school", "Sunday School", "lessons"));
});

test("every JSON file in public data is registered for display", async () => {
  const { LIBRARIES } = await loadTypeScriptModule("../src/lib/library-registry.ts");
  const dataFiles = (await readdir(new URL("../public/data/", import.meta.url)))
    .filter((fileName) => fileName.endsWith(".json"))
    .sort();
  assert.deepEqual(
    LIBRARIES.map((library) => library.dataFile).sort(),
    dataFiles,
    "every JSON file in public/data must be registered for display",
  );
});

test("every bundled library passes the runtime content validator", async () => {
  const [{ LIBRARIES }, { validateLibraryData }] = await Promise.all([
    loadTypeScriptModule("../src/lib/library-registry.ts"),
    loadTypeScriptModule("../src/lib/content-validator.ts"),
  ]);
  for (const library of LIBRARIES) {
    const data = JSON.parse(await readFile(new URL(`../public/data/${library.dataFile}`, import.meta.url), "utf8"));
    assert.equal(
      validateLibraryData(data, library.id, library.name, library.collection),
      data,
      `${library.dataFile} must be loadable by the app`,
    );
  }
});

test("Bible Study keeps only available weeks and assigns duplicate entries distinct IDs", async () => {
  const [{ LIBRARIES }, validator] = await Promise.all([
    loadTypeScriptModule("../src/lib/library-registry.ts"),
    loadTypeScriptModule("../src/lib/content-validator.ts"),
  ]);
  const { getLibrary, clearLibraryCache } = await loadTypeScriptModule("../src/lib/json-loader.ts", {
    "./library-registry": { LIBRARIES },
    "./content-validator": validator,
  });
  const source = JSON.parse(await readFile(new URL("../public/data/bible-study.json", import.meta.url), "utf8"));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(source), { status: 200 });
  try {
    const data = await getLibrary("bible-study");
    assert.deepEqual(data.studies.map((study) => study.week), source.studies.map((study) => study.week));
    assert.equal(data.studies.length, source.studies.length);
    assert.equal(new Set(data.studies.map((study) => study.id)).size, data.studies.length);
  } finally {
    clearLibraryCache();
    globalThis.fetch = originalFetch;
  }
});

test("one unavailable library does not block the other bundled libraries", async () => {
  const [{ LIBRARIES }, validator] = await Promise.all([
    loadTypeScriptModule("../src/lib/library-registry.ts"),
    loadTypeScriptModule("../src/lib/content-validator.ts"),
  ]);
  const { getLibraries, clearLibraryCache } = await loadTypeScriptModule("../src/lib/json-loader.ts", {
    "./library-registry": { LIBRARIES },
    "./content-validator": validator,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => {
    const fileName = String(path).split("/").pop();
    if (fileName === "bible-study.json") return new Response("", { status: 404 });
    const contents = await readFile(new URL(`../public/data/${fileName}`, import.meta.url), "utf8");
    return new Response(contents, { status: 200 });
  };
  try {
    const { libraries, errors } = await getLibraries();
    assert.equal(Object.keys(libraries).length, LIBRARIES.length - 1);
    assert.equal(libraries["sunday-school"].lessons.length > 0, true);
    assert.ok(errors.some((error) => error.startsWith("Bible Study:")));
  } finally {
    clearLibraryCache();
    globalThis.fetch = originalFetch;
  }
});

test("reports library validates all 17 complete form templates", async () => {
  const { validateLibraryData } = await loadTypeScriptModule("../src/lib/content-validator.ts");
  const library = JSON.parse(await readFile(new URL("../public/data/reports-forms.json", import.meta.url), "utf8"));
  assert.equal(validateLibraryData(library, "reports-forms", "Reports & Forms", "forms"), library);
  assert.throws(() => validateLibraryData({ ...library, forms: library.forms.slice(0, 16) }, "reports-forms", "Reports & Forms", "forms"));
  const invalidForms = [...library.forms];
  invalidForms[0] = { ...invalidForms[0], fields: [] };
  assert.throws(() => validateLibraryData({ ...library, forms: invalidForms }, "reports-forms", "Reports & Forms", "forms"));
});

test("PDF output contains searchable text and paginates long content", async () => {
  const { createDocumentPdf } = await loadTypeScriptModule("../src/lib/pdf-generator.ts");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (path) => {
    const font = String(path).endsWith("DejaVuSans-Bold.ttf") ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf";
    const bytes = await readFile(new URL(`../public/fonts/${font}`, import.meta.url));
    return new Response(bytes);
  };
  const paragraph = "A searchable church library document with readable text. ";
  try {
    const blob = await createDocumentPdf("Sample Lesson", "Sunday School", {
      scripture: "John 3:16",
      lessonContent: paragraph.repeat(1000),
    });
    assert.ok(blob.size > 10000);
    const document = await blob.text();
    assert.ok(document.includes("/ToUnicode"));
    assert.ok(document.includes("/FontFile2"));
    assert.ok((document.match(/\/Type \/Page\b/g) ?? []).length > 1);
    assert.ok(document.includes("DejaVuSans"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
