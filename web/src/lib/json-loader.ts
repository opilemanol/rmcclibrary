import { LIBRARIES } from "./library-registry";
import { validateLibraryData } from "./content-validator";
import type { LibraryData, LibraryId } from "./types";

const cache = new Map<LibraryId, LibraryData>();

function makeBibleStudyIdsUnique(data: LibraryData): LibraryData {
  if (data.libraryId !== "bible-study" || !data.studies) return data;

  const reservedIds = new Set(data.studies.map((study) => study.id));
  const usedIds = new Set<string>();
  const studies = data.studies.map((study) => {
    if (!usedIds.has(study.id)) {
      usedIds.add(study.id);
      return study;
    }

    let suffix = 2;
    let id = `${study.id}-${suffix}`;
    while (reservedIds.has(id) || usedIds.has(id)) {
      suffix += 1;
      id = `${study.id}-${suffix}`;
    }
    usedIds.add(id);
    return { ...study, id };
  });

  return studies.every((study, index) => study === data.studies?.[index])
    ? data
    : { ...data, studies };
}

export async function getLibrary(id: LibraryId): Promise<LibraryData> {
  const cached = cache.get(id);
  if (cached) return cached;

  const library = LIBRARIES.find((item) => item.id === id);
  if (!library) throw new Error(`Unknown library: ${id}`);

  const response = await fetch(`./data/${library.dataFile}`);
  if (!response.ok) {
    throw new Error(`Unable to load ${library.name}. Please reinstall or update the app.`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error(`${library.name} content is invalid. Please contact the app administrator.`);
  }

  const validated = makeBibleStudyIdsUnique(validateLibraryData(data, id, library.name, library.collection));
  cache.set(id, validated);
  return validated;
}

export async function getLibraries(): Promise<{
  libraries: Partial<Record<LibraryId, LibraryData>>;
  errors: string[];
}> {
  const results = await Promise.allSettled(LIBRARIES.map((library) => getLibrary(library.id)));
  const libraries: Partial<Record<LibraryId, LibraryData>> = {};
  const errors: string[] = [];

  results.forEach((result, index) => {
    const library = LIBRARIES[index];
    if (result.status === "fulfilled") {
      libraries[library.id] = result.value;
    } else {
      const detail = result.reason instanceof Error ? result.reason.message : "Content could not be loaded.";
      errors.push(`${library.name}: ${detail}`);
    }
  });

  return { libraries, errors };
}

export function clearLibraryCache(): void {
  cache.clear();
}
