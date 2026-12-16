import { createContext, createMemo, useContext, type JSX, type Accessor } from "solid-js";
import type { CategoryRecord } from "../../shared/category-catalog";
const CategoryImagesContext = createContext<Accessor<Readonly<Record<string, string>>>>(() => ({}));
export function CategoryImages(props: { icons: Readonly<Record<string, string>>; children: JSX.Element }) {
  const icons = createMemo(() => props.icons);
  return <CategoryImagesContext.Provider value={icons}>{props.children}</CategoryImagesContext.Provider>;
}
export function useCategoryIcon() {
  const icons = useContext(CategoryImagesContext);
  return (category: CategoryRecord | undefined) => {
    if (!category) return undefined;
    if (category.iconFile === "custom-category-icon:" + category.id) return icons()[category.id];
    return category.iconFile.startsWith("category-icons/") && !category.iconFile.includes("..")
      ? import.meta.env.BASE_URL + category.iconFile
      : undefined;
  };
}
