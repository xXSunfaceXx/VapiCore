import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack } from "solid-js";
import cytoscape, { type Core, type NodeSingular, type EventObject, type StylesheetStyle } from "cytoscape";
import type { AromaMapData, AromaMapNode } from "../../../shared/application/aroma-map-contract";
import { observeResize } from "../../components/observeResize";
import {
  nodeDiameter,
  connectionCounts,
  aromaVisualScale,
  layoutInput,
  projectPoint3D,
  rotatePoint3D,
  type Point3D
} from "./geometry";
import {
  nodeColor,
  nodeAppearance,
  nodeDisplayName,
  badgeMetrics,
  badgeLabel,
  GLASS_IMAGE_SCALE
} from "./appearance";
import type { AromaMapStore } from "./store";
import type { AromaMapText } from "./text";
import { runLayout } from "./layout-runner";
import { StatusMessage } from "../../status/Status";

export type GraphControls = { fit: () => void; reset: () => void; zoom: (factor: number) => void };
export function AromaGraph(props: {
  data: AromaMapData | null;
  store: AromaMapStore;
  mode?: "sphere" | "circle";
  label: string;
  text: AromaMapText;
  onPick: (ids: string[]) => void;
  onControls: (controls: GraphControls | null) => void;
}) {
  // The page remounts the renderer on a mode change to release image caches.
  const mode = untrack(() => props.mode ?? "sphere");
  const flat = mode === "circle";
  let host!: HTMLDivElement;
  let cy: Core | undefined;
  let disposed = false,
    fitted = false;
  let layoutAbort: AbortController | undefined;
  let generation = 0;
  const [arranging, setArranging] = createSignal(false);
  const [layoutFailed, setLayoutFailed] = createSignal(false);
  const connections = createMemo(() => connectionCounts(props.data ?? { nodes: [], edges: [] }));
  const centers = createMemo(() => props.store.focusIds());
  const combination = () => !!props.data?.selection.combinationIds.length;
  const scale = createMemo(() =>
    props.data ? aromaVisualScale(props.data) : { values: new Map<string, number>(), maximum: 1 }
  );
  let frame = 0,
    radius = 350;
  let rotation: { x: number; y: number; points: Map<string, Point3D> } | null = null;
  let measureLabel = (text: string) => Array.from(text).length * 0.6;
  const [tooltip, setTooltip] = createSignal<{ id: string; x: number; y: number } | null>(null);
  const hovered = () => props.data?.nodes.find((node) => node.id === tooltip()?.id);
  const nodeId = (id: string) => "aroma:" + id;
  const edgeId = (id: string) => "pair:" + id;
  const graphState = untrack(() => props.store.graphState);
  const positions = graphState.positions;
  const saveViewport = () => {
    if (cy && props.store.ready()) graphState.viewport = { zoom: cy.zoom(), pan: { ...cy.pan() } };
  };
  const project = () => {
    if (!cy || disposed || flat) return;
    untrack(() =>
      cy!.batch(() => {
        cy!.nodes().forEach((node) => {
          const world = positions.get(node.data("identity"));
          if (!world) return;
          const p = projectPoint3D(world, radius);
          node.position({ x: p.x, y: p.y });
          const metrics = badgeMetrics(node.data("diameter") * p.scale, cy!.zoom(), node.hasClass("focused"));
          node.data({
            label: metrics.labelVisible
              ? badgeLabel(
                  node.data("displayName"),
                  (metrics.diameter * 0.65) / metrics.fontSize,
                  measureLabel
                )
              : "",
            labelSize: metrics.fontSize,
            worldX: world.x,
            worldY: world.y,
            worldZ: world.z,
            projectedDiameter: metrics.diameter,
            depth: p.depth,
            layer: 10000 + Math.round(p.depth * 1000)
          });
        });
      })
    );
  };
  const scheduleProjection = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        project();
      });
  };
  const stopRotation = () => {
    rotation = null;
    host?.classList.remove("is-rotating");
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      project();
    }
  };
  const fit = () => {
    if (cy?.nodes().length) {
      cy.zoom(1);
      project();
      const visible = cy.nodes().filter((n) => !n.hasClass("concealed"));
      if (visible.length) cy.fit(visible, 58);
      project();
      saveViewport();
    }
  };
  function nodeData(node: AromaMapNode, strength: number, maximum: number, degree: number) {
    const diameter = nodeDiameter(strength, maximum);
    const labelSize = Math.max(12, diameter * 0.095);
    return {
      id: nodeId(node.id),
      identity: node.id,
      name: node.name,
      manufacturer: node.manufacturer,
      displayName: nodeDisplayName(node),
      context: node.context,
      label: flat
        ? badgeLabel(nodeDisplayName(node), (diameter * 0.74) / labelSize, measureLabel) + "\n" + node.recipes
        : badgeLabel(nodeDisplayName(node), 12),
      labelSize: flat ? labelSize : 12,
      connections: degree,
      recipes: node.recipes,
      strength,
      diameter,
      ...(flat
        ? { color: nodeColor(strength, maximum), foreground: "#071018" }
        : nodeAppearance(node, strength, maximum))
    };
  }

  function style(): StylesheetStyle[] {
    return [
      {
        selector: "node",
        style: {
          shape: "ellipse",
          width: "data(projectedDiameter)",
          height: "data(projectedDiameter)",
          label: "data(label)",
          color: "data(foreground)",
          "font-size": "data(labelSize)",
          "font-family": "Segoe UI, sans-serif",
          "font-weight": 600,
          "text-valign": "center",
          "text-halign": "center",
          "text-margin-y": flat ? 0 : (node: NodeSingular) => node.data("projectedDiameter") * 0.26,
          "text-wrap": "wrap",
          "text-max-width": (node: NodeSingular) =>
            node.data("projectedDiameter") * (flat ? 0.76 : 0.66) + "px",
          "text-overflow-wrap": "whitespace",
          "text-events": "no",
          ...(flat
            ? {
                "background-color": "data(color)",
                "background-opacity": 1,
                "background-image": "none",
                "bounds-expansion": 0
              }
            : {
                "background-opacity": 0,
                "background-image-opacity": 1,
                "background-image": "data(image)",
                "background-fit": "none",
                "background-width": (node: NodeSingular) =>
                  node.data("projectedDiameter") * GLASS_IMAGE_SCALE,
                "background-height": (node: NodeSingular) =>
                  node.data("projectedDiameter") * GLASS_IMAGE_SCALE,
                "background-clip": "none",
                "bounds-expansion": (node: NodeSingular) => node.data("projectedDiameter") * 0.015
              }),
          "border-width": 0,
          "underlay-opacity": 0,
          "overlay-opacity": 0,
          opacity: 1,
          "z-index": (node: NodeSingular) => node.data("layer"),
          "z-index-compare": "manual",
          "min-zoomed-font-size": 0
        }
      },
      {
        selector: "edge",
        style: {
          width: "mapData(recipes, 1, 16, 1.1, 4)",
          "line-color": "data(color)",
          opacity: 1,
          "curve-style": "straight",
          "source-endpoint": "outside-to-node",
          "target-endpoint": "outside-to-node",
          "source-distance-from-node": 0,
          "target-distance-from-node": 0,
          "overlay-opacity": 0,
          "z-index": 1,
          "z-index-compare": "manual"
        }
      },
      { selector: "node.focused, node.hovered", style: { "font-weight": 700 } },
      { selector: "edge.focused", style: { width: "mapData(recipes, 1, 16, 4.5, 9)", "z-index": 20 } },
      { selector: ".concealed", style: { display: "none" } }
    ];
  }
  const highlight = () => {
    if (!cy) return;
    const selected = props.store.selection().selectedIds;
    const focused = centers();
    const ids = selected.length ? selected : focused;
    const group = combination();
    untrack(() =>
      cy!.batch(() => {
        cy!.elements().removeClass("focused concealed");
        const nodes = cy!.nodes().filter((n) => ids.includes(n.data("identity")));
        if (!nodes.length) return;
        if (group || (flat && !focused.length)) {
          nodes.addClass("focused");
          if (group) {
            cy!
              .nodes()
              .filter((node) => focused.includes(node.data("identity")))
              .addClass("focused");
            nodes.connectedEdges().addClass("focused");
          }
          return;
        }
        const edges = nodes.connectedEdges();
        const related = nodes.union(edges.connectedNodes());
        cy!.nodes().difference(related).addClass("concealed");
        cy!.edges().difference(edges).addClass("concealed");
        edges.addClass("focused");
        nodes.addClass("focused");
      })
    );
    project();
  };
  const applyGraph = (data: AromaMapData) => {
    if (!cy || disposed) return;
    graphState.mode = mode;
    const counts = untrack(connections);
    const { values: strengths, maximum } = untrack(scale);
    const focused = new Set(centers());
    const edges = flat
      ? focused.size
        ? data.edges.filter((edge) => focused.has(edge.source) || focused.has(edge.target))
        : []
      : data.edges;
    const ids = new Set([...data.nodes.map((n) => nodeId(n.id)), ...edges.map((e) => edgeId(e.id))]);
    if (!flat)
      radius = data.nodes.reduce((largest, node) => {
        const p = positions.get(node.id)!;
        return Math.max(largest, Math.hypot(p.x, p.y, p.z));
      }, 220);
    // Outer, unrelated nodes must not flatten the focused partner sphere's perspective.
    if (focused.size && !flat) {
      const partner = data.edges.find((edge) => focused.has(edge.source) !== focused.has(edge.target));
      const p = partner && positions.get(focused.has(partner.source) ? partner.target : partner.source);
      if (p) radius = Math.max(220, Math.hypot(p.x, p.y, p.z));
    }
    untrack(() =>
      cy!.batch(() => {
        cy!
          .elements()
          .filter((e) => !ids.has(e.id()))
          .remove();
        for (const node of data.nodes) {
          const world = positions.get(node.id)!;
          const p = flat ? { x: world.x, y: world.y, scale: 1, depth: 0 } : projectPoint3D(world, radius);
          const values = {
            ...nodeData(node, strengths.get(node.id) ?? 0, maximum, counts.get(node.id) ?? 0),
            projectedDiameter: nodeDiameter(strengths.get(node.id) ?? 0, maximum) * p.scale,
            worldX: world.x,
            worldY: world.y,
            worldZ: world.z,
            depth: p.depth,
            layer: 10000
          };
          let element = cy!.getElementById(nodeId(node.id));
          if (!element.length)
            element = cy!.add({ group: "nodes", data: values, position: { x: p.x, y: p.y } });
          else {
            element.data(values);
            if (flat) element.position({ x: p.x, y: p.y });
          }
        }
        for (const edge of edges) {
          const values = {
            ...edge,
            id: edgeId(edge.id),
            source: nodeId(edge.source),
            target: nodeId(edge.target),
            color: cy!
              .getElementById(nodeId(focused.has(edge.source) ? edge.target : edge.source))
              .data("color")
          };
          const element = cy!.getElementById(values.id);
          if (element.length) element.data(values);
          else cy!.add({ group: "edges", data: values });
        }
      })
    );
    highlight();
  };
  const sync = async () => {
    if (!cy || disposed) return;
    const version = ++generation;
    layoutAbort?.abort();
    layoutAbort = undefined;
    setArranging(false);
    stopRotation();
    setTooltip(null);
    cy.elements().removeClass("hovered");
    const data = untrack(() => props.data);
    if (!data) {
      cy.elements().remove();
      setArranging(false);
      return;
    }
    const input = untrack(() => layoutInput(data, props.store.center(), mode));
    const key = JSON.stringify(input);
    const rearrange = key !== graphState.layoutKey || data.nodes.some((n) => !graphState.positions.has(n.id));
    setLayoutFailed(false);
    if (rearrange) {
      const abort = new AbortController();
      layoutAbort = abort;
      setArranging(true);
      try {
        const next = await runLayout(input, abort.signal);
        if (!next || disposed || version !== generation) return;
        graphState.positions.clear();
        for (const [id, point] of next) graphState.positions.set(id, point);
        graphState.layoutKey = key;
      } catch {
        if (!disposed && version === generation) setLayoutFailed(true);
        return;
      } finally {
        if (!disposed && version === generation) setArranging(false);
      }
    }
    if (disposed || version !== generation) return;
    untrack(() => applyGraph(data));
    if ((!fitted && data.nodes.length) || rearrange) {
      fit();
      fitted = true;
    }
  };
  onMount(() => {
    if (graphState.mode !== mode) {
      positions.clear();
      graphState.layoutKey = undefined;
      graphState.viewport = undefined;
      graphState.mode = mode;
    }
    const context = document.createElement("canvas").getContext("2d");
    if (context) {
      context.font = '700 100px "Segoe UI", sans-serif';
      const widths = new Map<string, number>();
      measureLabel = (text) => {
        const cached = widths.get(text);
        if (cached !== undefined) return cached;
        const width = context.measureText(text).width / 100;
        if (widths.size >= 2048) widths.delete(widths.keys().next().value!);
        widths.set(text, width);
        return width;
      };
    }
    const saved = graphState.viewport;
    fitted = !!saved;
    cy = cytoscape({
      container: host,
      elements: [],
      style: style(),
      layout: { name: "preset" },
      minZoom: 0.08,
      maxZoom: 6,
      boxSelectionEnabled: false,
      autounselectify: true,
      ...(saved ? { zoom: saved.zoom, pan: saved.pan } : {})
    });
    props.onControls({
      fit,
      reset: () =>
        untrack(() => {
          stopRotation();
          setTooltip(null);
          cy?.nodes().removeClass("hovered");
          host.style.cursor = "";
          positions.clear();
          graphState.layoutKey = undefined;
          fitted = false;
          void sync();
        }),
      zoom: (factor) => {
        if (cy)
          cy.zoom({
            level: cy.zoom() * factor,
            renderedPosition: { x: host.clientWidth / 2, y: host.clientHeight / 2 }
          });
      }
    });
    cy.on("tap", "node", (event) => untrack(() => props.onPick([event.target.data("identity")])));
    cy.on("tap", "edge", (event) =>
      untrack(() =>
        props.onPick([event.target.source().data("identity"), event.target.target().data("identity")])
      )
    );
    cy.on("drag", "node", (event) => {
      const node = event.target as NodeSingular;
      const point = positions.get(node.data("identity"));
      if (!point) return;
      const scale = flat ? 1 : projectPoint3D(point, radius).scale;
      positions.set(node.data("identity"), {
        x: node.position("x") / scale,
        y: node.position("y") / scale,
        z: flat ? 0 : point.z
      });
      if (flat) node.data({ worldX: node.position("x"), worldY: node.position("y"), worldZ: 0 });
      setTooltip(null);
    });
    if (!flat) cy.on("zoom", scheduleProjection);
    cy.on("pan zoom", () =>
      untrack(() => {
        saveViewport();
        setTooltip(null);
      })
    );
    const showTooltip = (event: EventObject) => {
      if (rotation) return;
      const node = event.target as NodeSingular;
      node.addClass("hovered");
      host.style.cursor = "pointer";
      const position = event.renderedPosition ?? node.renderedPosition();
      setTooltip({
        id: node.data("identity"),
        x: Math.max(8, Math.min(host.clientWidth - 238, position.x + 16)),
        y: Math.max(8, Math.min(host.clientHeight - 110, position.y + 16))
      });
    };
    cy.on("mouseover mousemove", "node", showTooltip);
    cy.on("mouseout", "node", (event) => {
      (event.target as NodeSingular).removeClass("hovered");
      host.style.cursor = "";
      setTooltip(null);
    });
    const mouse = (event: EventObject) => event.originalEvent as MouseEvent | undefined;
    cy.on("cxttapstart", (event) =>
      untrack(() => {
        const p = mouse(event);
        if (!p || !cy || arranging() || flat) return;
        rotation = {
          x: p.clientX,
          y: p.clientY,
          points: new Map([...positions].map(([id, point]) => [id, { ...point }]))
        };
        setTooltip(null);
        host.classList.add("is-rotating");
      })
    );
    cy.on("cxtdrag", (event) => {
      const p = mouse(event),
        start = rotation;
      if (!p || !start) return;
      for (const [id, point] of start.points)
        positions.set(
          id,
          rotatePoint3D(point, (p.clientX - start.x) * 0.008, -(p.clientY - start.y) * 0.008)
        );
      scheduleProjection();
    });
    cy.on("cxttapend", stopRotation);
    const contextMenu = (event: Event) => event.preventDefault();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        stopRotation();
        setTooltip(null);
      }
      if (event.target !== host || event.ctrlKey || event.metaKey) return;
      if (["+", "=", "-", "Home", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
        event.preventDefault();
      if (event.key === "+" || event.key === "=") cy?.zoom(cy.zoom() * 1.2);
      if (event.key === "-") cy?.zoom(cy.zoom() / 1.2);
      if (event.key === "Home") fit();
      if (event.key.startsWith("Arrow")) {
        if (flat) {
          cy?.panBy({
            x: event.key === "ArrowRight" ? 40 : event.key === "ArrowLeft" ? -40 : 0,
            y: event.key === "ArrowDown" ? 40 : event.key === "ArrowUp" ? -40 : 0
          });
          return;
        }
        const yaw = event.key === "ArrowRight" ? 0.12 : event.key === "ArrowLeft" ? -0.12 : 0;
        const pitch = event.key === "ArrowUp" ? 0.12 : event.key === "ArrowDown" ? -0.12 : 0;
        for (const [id, point] of positions) positions.set(id, rotatePoint3D(point, yaw, pitch));
        scheduleProjection();
      }
    };
    let zoomRestore: ReturnType<typeof setTimeout> | undefined;
    const stopZoom = (event: WheelEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        !(event.target instanceof Node) ||
        !host.contains(event.target)
      )
        return;
      cy?.userZoomingEnabled(false);
      clearTimeout(zoomRestore);
      zoomRestore = setTimeout(() => cy?.userZoomingEnabled(true), 0);
    };
    host.addEventListener("contextmenu", contextMenu);
    window.addEventListener("wheel", stopZoom, { capture: true });
    window.addEventListener("mouseup", stopRotation);
    window.addEventListener("blur", stopRotation);
    document.addEventListener("visibilitychange", stopRotation);
    window.addEventListener("keydown", key);
    const stopResize = observeResize([host], () => cy?.resize());
    void sync();
    onCleanup(() => {
      clearTimeout(zoomRestore);
      stopRotation();
      saveViewport();
      disposed = true;
      generation++;
      layoutAbort?.abort();
      stopResize();
      props.onControls(null);
      host.removeEventListener("contextmenu", contextMenu);
      window.removeEventListener("wheel", stopZoom, true);
      window.removeEventListener("mouseup", stopRotation);
      window.removeEventListener("blur", stopRotation);
      document.removeEventListener("visibilitychange", stopRotation);
      window.removeEventListener("keydown", key);
      cy?.destroy();
      cy = undefined;
    });
  });
  createEffect(
    on(
      () =>
        JSON.stringify([
          props.data?.nodes,
          flat && !centers().length ? null : props.data?.edges,
          props.data?.referenceMax,
          centers()
        ]),
      () => void sync()
    )
  );
  createEffect(on(() => [props.store.selection().selectedIds, centers()], highlight));
  return (
    <>
      <Show when={arranging()}>
        <StatusMessage source="aroma-map-layout" active level="info">
          {props.text("arranging")}
        </StatusMessage>
      </Show>
      <Show when={layoutFailed()}>
        <StatusMessage
          source="aroma-map-layout-error"
          level="error"
          actions={[{ id: "retry", label: props.text("retry"), run: () => void sync() }]}
        >
          {props.text("layoutFailed")}
        </StatusMessage>
      </Show>
      <div
        ref={host}
        class="aroma-map-canvas"
        tabIndex={0}
        role="img"
        aria-label={props.label}
        aria-busy={arranging()}
        data-layout={mode}
        inert={arranging()}
      />
      <Show when={tooltip() && hovered()}>
        <div
          class="aroma-map-tooltip"
          role="tooltip"
          style={{
            left: tooltip()!.x + "px",
            top: tooltip()!.y + "px",
            "--aroma-color": nodeColor(scale().values.get(hovered()!.id) ?? 0, scale().maximum)
          }}
        >
          <strong>{hovered()!.name}</strong>
          <span>{hovered()!.manufacturer}</span>
          <Show when={!centers().length || centers().includes(hovered()!.id)}>
            <span>
              {connections().get(hovered()!.id) ?? 0}{" "}
              {props.text(
                hovered()!.connections === undefined ? "connectionCount" : "connectionsBeforeLimit"
              )}
            </span>
          </Show>
          <Show when={hovered()!.context}>
            <span>{props.text("partners")}</span>
          </Show>
          <span>
            {hovered()!.recipes}{" "}
            {props.text(
              combination() || (centers().length && !centers().includes(hovered()!.id))
                ? "sharedRecipes"
                : "recipeCount"
            )}
          </span>
        </div>
      </Show>
    </>
  );
}
