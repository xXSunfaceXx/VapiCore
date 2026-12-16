import type { IconName } from "../../components/Icon";
import type { Language } from "../../labels";

export type ManualGroupId = "start" | "mixing" | "library" | "analysis" | "settings" | "data";
export type ManualText = (key: string) => string;
export type ManualControl = {
  labelKey: string;
  descriptionKey: string;
  icon?: IconName;
};
export type ManualSection = {
  id: string;
  titleKey: string;
  paragraphs?: string[];
  controls?: ManualControl[];
  steps?: string[];
};
export type ManualChapter = {
  id: string;
  groupId: ManualGroupId;
  titleKey: string;
  leadKey: string;
  icon?: IconName;
  iconContext?: boolean;
  sections: ManualSection[];
  related?: string[];
};
export const manualGroups: ManualGroupId[] = ["start", "mixing", "library", "analysis", "settings", "data"];

export function sectionKeys(section: ManualSection) {
  return [
    section.titleKey,
    ...(section.paragraphs ?? []),
    ...(section.steps ?? []),
    ...(section.controls ?? []).flatMap((control) => [control.labelKey, control.descriptionKey])
  ];
}

export const normalizeManualSearch = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/ß/g, "ss").trim();

export function indexManual(chapters: readonly ManualChapter[], text: ManualText) {
  return chapters.map((chapter) => ({
    chapter,
    heading: normalizeManualSearch(text(chapter.titleKey) + " " + text(chapter.leadKey)),
    sections: chapter.sections.map((section) => ({
      section,
      content: normalizeManualSearch(sectionKeys(section).map(text).join(" "))
    }))
  }));
}

const conjunctions: Partial<Record<Language, readonly string[]>> = {
  de: ["und"],
  en: ["and"],
  fr: ["et"],
  es: ["y", "e"]
};

export function searchManual(index: ReturnType<typeof indexManual>, query: string, language: Language) {
  const terms = normalizeManualSearch(query).split(/\s+/).filter(Boolean);
  return index.flatMap((entry) => {
    const sections = entry.sections.filter((item) => {
      const content = entry.heading + " " + item.content;
      return terms.every(
        (term) =>
          content.includes(term) || (conjunctions[language]?.includes(term) && content.includes(" & "))
      );
    });
    return sections.length
      ? [{ chapter: entry.chapter, sections: sections.map((item) => item.section) }]
      : [];
  });
}
