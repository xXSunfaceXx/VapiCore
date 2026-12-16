import { manualCatalog } from "./catalog";
import { For, Show, batch, createMemo, createSignal, onMount } from "solid-js";
import type { Language } from "../../labels";
import { Icon } from "../../components/Icon";
import { translate } from "../../translations/runtime";
import { manualChapters } from "./chapters";
import { indexManual, manualGroups, searchManual, type ManualChapter } from "./model";
import { manualFontSizes, type ManualReadingState } from "./reading-state";
import "./manual.css";

const chapterLogos: Record<string, string> = {
  calculator: "Rechner",
  "base-calculator": "Basenrechner",
  ingredients: "Zutaten",
  manufacturers: "Zutaten",
  recipes: "Rezepte",
  premixes: "Premixe",
  liquids: "Liquids",
  shopping: "Kaufliste",
  storage: "Lagermanager",
  statistics: "Statistik",
  "aroma-map": "Aromakarte"
};
function ChapterIcon(props: { chapter: ManualChapter }) {
  return (
    <Show
      when={chapterLogos[props.chapter.id]}
      fallback={
        <Show when={props.chapter.icon}>
          {(icon) => <Icon name={icon()} context={props.chapter.iconContext} />}
        </Show>
      }
    >
      {(logo) => (
        <img
          class="manual-chapter-icon"
          src={`${import.meta.env.BASE_URL}ui-icons/navigation/${logo()}.svg`}
          alt=""
          draggable={false}
        />
      )}
    </Show>
  );
}

export function ManualPage(props: { language: Language; reading: ManualReadingState }) {
  const text = (key: string) => translate(manualCatalog, "manual", props.language, key);
  const [query, setQuery] = createSignal("");
  const [mobileContents, setMobileContents] = createSignal(false);
  const [closedGroups, setClosedGroups] = createSignal<ReadonlySet<string>>(new Set());
  const index = createMemo(() => indexManual(manualChapters, text));
  const results = createMemo(() => searchManual(index(), query(), props.language));
  const active = createMemo(
    () => manualChapters.find((chapter) => chapter.id === props.reading.chapter()) ?? manualChapters[0]!
  );
  const chapterIndex = createMemo(() => manualChapters.indexOf(active()));
  let reader!: HTMLDivElement;
  let search!: HTMLInputElement;
  const trackReading = () => {
    const top = reader.scrollTop;
    if (top === props.reading.scrollTop()) return;
    const sections = reader.querySelectorAll<HTMLElement>("[data-manual-section]");
    const readingLine = reader.getBoundingClientRect().top + Math.min(80, reader.clientHeight / 4);
    let section = "";
    if (top > 0 && top + reader.clientHeight >= reader.scrollHeight - 1) {
      section = sections[sections.length - 1]?.dataset.manualSection ?? "";
    } else if (top > 0) {
      for (const element of sections) {
        if (element.getBoundingClientRect().top > readingLine) break;
        section = element.dataset.manualSection ?? "";
      }
    }
    batch(() => {
      props.reading.setScrollTop(top);
      props.reading.setSection(section);
    });
  };
  const open = (id: string, section = "") => {
    const chapter = manualChapters.find((item) => item.id === id);
    if (!chapter) return;
    batch(() => {
      props.reading.setChapter(id);
      props.reading.setSection(section);
      props.reading.expand(id, true);
      setMobileContents(false);
      setClosedGroups((previous) => new Set([...previous].filter((group) => group !== chapter.groupId)));
    });
    // The new article is rendered. Record its actual scroll position before queued scroll events run.
    const target = reader.querySelector<HTMLElement>(section ? `[data-manual-section="${section}"]` : "h2");
    reader.scrollTop =
      section && target
        ? reader.scrollTop + target.getBoundingClientRect().top - reader.getBoundingClientRect().top - 20
        : 0;
    props.reading.setScrollTop(reader.scrollTop);
    (target?.querySelector<HTMLElement>("h3") ?? target)?.focus({ preventScroll: true });
  };
  const toggleGroup = (group: string) =>
    setClosedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  const previous = () => manualChapters[chapterIndex() - 1];
  const next = () => manualChapters[chapterIndex() + 1];
  onMount(() => {
    reader.scrollTop = props.reading.scrollTop();
  });

  return (
    <section
      class="manual-page"
      aria-label={text("manual.title")}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          search.focus();
        }
      }}
    >
      <header class="manual-toolbar">
        <h1>{text("manual.title")}</h1>
        <button
          class="manual-contents-toggle"
          type="button"
          aria-expanded={mobileContents()}
          aria-controls="manual-contents"
          onClick={() => setMobileContents(!mobileContents())}
        >
          {text("manual.contents")}
        </button>
        <div class="manual-search">
          <Icon name="search" />
          <input
            ref={search}
            type="search"
            aria-label={text("manual.search")}
            placeholder={text("manual.search")}
            value={query()}
            onInput={(event) => {
              setQuery(event.currentTarget.value);
              setMobileContents(!!event.currentTarget.value.trim());
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setQuery("");
              }
              if (event.key === "Enter" && query().trim() && results()[0]) {
                event.preventDefault();
                const result = results()[0]!;
                open(result.chapter.id, result.sections[0]?.id);
              }
            }}
          />
          <Show when={query()}>
            <button
              type="button"
              title={text("manual.clearSearch")}
              aria-label={text("manual.clearSearch")}
              onClick={() => {
                setQuery("");
                search.focus();
              }}
            >
              <Icon name="close" class="button-cross" />
            </button>
          </Show>
        </div>
        <div class="manual-font-controls" role="group" aria-label={text("manual.fontSize")}>
          <button
            type="button"
            aria-label={text("manual.smaller")}
            title={text("manual.smaller")}
            disabled={props.reading.fontSize() === manualFontSizes[0]}
            onClick={() => props.reading.resize(-1)}
          >
            A−
          </button>
          <button
            class="manual-font-value"
            type="button"
            title={text("manual.resetFont")}
            aria-label={text("manual.resetFont")}
            onClick={() => props.reading.resize(0)}
          >
            {props.reading.fontSize()} %
          </button>
          <button
            type="button"
            aria-label={text("manual.larger")}
            title={text("manual.larger")}
            disabled={props.reading.fontSize() === manualFontSizes.at(-1)}
            onClick={() => props.reading.resize(1)}
          >
            A+
          </button>
        </div>
      </header>
      <div class="manual-body" classList={{ "manual-mobile-contents": mobileContents() }}>
        <nav
          class="manual-tree"
          id="manual-contents"
          aria-label={text("manual.contents")}
          onKeyDown={(event) => {
            const target = event.target;
            if (!(target instanceof HTMLButtonElement)) return;
            const keys = ["ArrowDown", "ArrowUp", "Home", "End", "ArrowLeft", "ArrowRight"];
            if (!keys.includes(event.key)) return;
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")
            ).filter((button) => !button.closest("[hidden]"));
            const index = buttons.indexOf(target);
            if (index < 0) return;
            event.preventDefault();
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              const expanded = target.getAttribute("aria-expanded");
              if (expanded === String(event.key === "ArrowLeft")) target.click();
              else if (event.key === "ArrowLeft")
                target
                  .closest(".manual-tree-chapter")
                  ?.querySelector<HTMLButtonElement>(".manual-branch-toggle")
                  ?.focus();
              return;
            }
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? buttons.length - 1
                  : Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
            buttons[next]?.focus();
          }}
        >
          <Show
            when={results().length}
            fallback={
              <p class="manual-empty" role="status">
                {text("manual.noResults")}
              </p>
            }
          >
            <For each={manualGroups}>
              {(group) => {
                const entries = createMemo(() =>
                  results().filter((entry) => entry.chapter.groupId === group)
                );
                const expanded = () => !!query().trim() || !closedGroups().has(group);
                return (
                  <Show when={entries().length}>
                    <div class="manual-tree-group">
                      <button
                        type="button"
                        class="manual-group-toggle"
                        disabled={!!query().trim()}
                        aria-expanded={expanded()}
                        aria-controls={`manual-group-${group}`}
                        onClick={() => toggleGroup(group)}
                      >
                        <span
                          class="manual-chevron"
                          classList={{ "is-expanded": expanded() }}
                          aria-hidden="true"
                        />
                        {text(`manual.groups.${group}`)}
                      </button>
                      <ul id={`manual-group-${group}`} hidden={!expanded()}>
                        <For each={entries()}>
                          {(entry) => {
                            const expandedChapter = () =>
                              !!query().trim() || props.reading.expanded().has(entry.chapter.id);
                            return (
                              <li class="manual-tree-chapter">
                                <div
                                  class="manual-chapter-row"
                                  classList={{ "is-current": active().id === entry.chapter.id }}
                                >
                                  <button
                                    class="manual-branch-toggle"
                                    type="button"
                                    disabled={!!query().trim()}
                                    aria-label={`${text(expandedChapter() ? "manual.collapse" : "manual.expand")}: ${text(entry.chapter.titleKey)}`}
                                    aria-expanded={expandedChapter()}
                                    aria-controls={`manual-branch-${entry.chapter.id}`}
                                    onClick={() => props.reading.expand(entry.chapter.id, !expandedChapter())}
                                  >
                                    <span
                                      class="manual-chevron"
                                      classList={{ "is-expanded": expandedChapter() }}
                                      aria-hidden="true"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    class="manual-chapter-link"
                                    aria-current={active().id === entry.chapter.id ? "page" : undefined}
                                    onClick={() => open(entry.chapter.id)}
                                  >
                                    <ChapterIcon chapter={entry.chapter} />
                                    <span>{text(entry.chapter.titleKey)}</span>
                                  </button>
                                </div>
                                <ul
                                  class="manual-tree-sections"
                                  id={`manual-branch-${entry.chapter.id}`}
                                  hidden={!expandedChapter()}
                                >
                                  <For each={entry.sections}>
                                    {(section) => (
                                      <li>
                                        <button
                                          type="button"
                                          aria-current={
                                            active().id === entry.chapter.id &&
                                            props.reading.section() === section.id
                                              ? "location"
                                              : undefined
                                          }
                                          onClick={() => open(entry.chapter.id, section.id)}
                                        >
                                          {text(section.titleKey)}
                                        </button>
                                      </li>
                                    )}
                                  </For>
                                </ul>
                              </li>
                            );
                          }}
                        </For>
                      </ul>
                    </div>
                  </Show>
                );
              }}
            </For>
          </Show>
        </nav>
        <div
          class="manual-reader"
          ref={reader}
          style={{ "--manual-font-scale": String(props.reading.fontSize() / 100) }}
          onScroll={trackReading}
        >
          <article class="manual-article" aria-labelledby="manual-chapter-title">
            <header class="manual-article-heading">
              <p class="manual-breadcrumb">{text(`manual.groups.${active().groupId}`)}</p>
              <h2 id="manual-chapter-title" tabIndex={-1}>
                <ChapterIcon chapter={active()} />
                {text(active().titleKey)}
              </h2>
              <p class="manual-lead">{text(active().leadKey)}</p>
            </header>
            <For each={active().sections}>
              {(section) => (
                <section class="manual-section" data-manual-section={section.id}>
                  <h3 tabIndex={-1}>{text(section.titleKey)}</h3>
                  <For each={section.paragraphs}>{(key) => <p>{text(key)}</p>}</For>
                  <Show when={section.steps?.length}>
                    <ol class="manual-steps">
                      <For each={section.steps}>{(key) => <li>{text(key)}</li>}</For>
                    </ol>
                  </Show>
                  <Show when={section.controls?.length}>
                    <dl class="manual-controls">
                      <For each={section.controls}>
                        {(control) => (
                          <div>
                            <dt>
                              <Show when={control.icon}>{(icon) => <Icon name={icon()} context />}</Show>
                              <span>{text(control.labelKey)}</span>
                            </dt>
                            <dd>{text(control.descriptionKey)}</dd>
                          </div>
                        )}
                      </For>
                    </dl>
                  </Show>
                </section>
              )}
            </For>
            <Show when={active().related?.length}>
              <aside class="manual-related">
                <h3>{text("manual.related")}</h3>
                <ul>
                  <For each={active().related}>
                    {(id) => (
                      <Show when={manualChapters.find((chapter) => chapter.id === id)}>
                        {(chapter) => (
                          <li>
                            <button type="button" onClick={() => open(id)}>
                              {text(chapter().titleKey)}
                            </button>
                          </li>
                        )}
                      </Show>
                    )}
                  </For>
                </ul>
              </aside>
            </Show>
            <footer class="manual-pagination">
              <span>
                <Show when={previous()}>
                  {(chapter) => (
                    <button type="button" title={text("manual.previous")} onClick={() => open(chapter().id)}>
                      ← {text(chapter().titleKey)}
                    </button>
                  )}
                </Show>
              </span>
              <span>
                <Show when={next()}>
                  {(chapter) => (
                    <button type="button" title={text("manual.next")} onClick={() => open(chapter().id)}>
                      {text(chapter().titleKey)} →
                    </button>
                  )}
                </Show>
              </span>
            </footer>
          </article>
        </div>
      </div>
    </section>
  );
}
