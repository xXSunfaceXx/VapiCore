import type { ParentProps } from "solid-js";
import { Icon } from "./Icon";
import { TableColumnsMenu } from "./TableColumnsMenu";
import type { TableColumnsProps } from "./TableColumnsPanel";
import { tableDensities, type TableDensity } from "../table-layout";

type DensityProps = Pick<TableColumnsProps, "text" | "layout" | "onLayout"> & {
  defaultDensity: TableDensity;
};

export function TableDensityControls(props: ParentProps<DensityProps>) {
  const density = () => props.layout.density ?? props.defaultDensity;
  return (
    <div class="table-layout-controls">
      <button
        type="button"
        class="icon-button"
        title={props.text("density")}
        aria-label={props.text("density")}
        onClick={() =>
          props.onLayout({
            ...props.layout,
            density: tableDensities[(tableDensities.indexOf(density()) + 1) % tableDensities.length]!
          })
        }
      >
        <Icon name="density" />
      </button>
      {props.children}
    </div>
  );
}

export function TableLayoutControls(
  props: DensityProps & TableColumnsProps & { tableKey: string; mount: () => HTMLElement }
) {
  return (
    <TableDensityControls {...props}>
      <TableColumnsMenu
        reorderable={props.reorderable}
        tableKey={props.tableKey}
        columns={props.columns}
        layout={props.layout}
        onLayout={props.onLayout}
        text={props.text}
        mount={props.mount}
      />
    </TableDensityControls>
  );
}
