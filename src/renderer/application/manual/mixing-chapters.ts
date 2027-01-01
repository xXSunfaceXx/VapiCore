import type { ManualChapter } from "./model";

export const mixingChapters: ManualChapter[] = [
  {
    id: "basics",
    icon: "info",
    iconContext: true,
    groupId: "start",
    titleKey: "manual.mixing.basics.title",
    leadKey: "manual.mixing.basics.lead",
    sections: [
      {
        id: "objects",
        titleKey: "manual.mixing.basics.objects.title",
        controls: [
          {
            labelKey: "manual.mixing.basics.objects.ingredients.label",
            descriptionKey: "manual.mixing.basics.objects.ingredients.description"
          },
          {
            labelKey: "manual.mixing.basics.objects.recipes.label",
            descriptionKey: "manual.mixing.basics.objects.recipes.description"
          },
          {
            labelKey: "manual.mixing.basics.objects.premixes.label",
            descriptionKey: "manual.mixing.basics.objects.premixes.description"
          },
          {
            labelKey: "manual.mixing.basics.objects.liquids.label",
            descriptionKey: "manual.mixing.basics.objects.liquids.description"
          },
          {
            labelKey: "manual.mixing.basics.objects.storage.label",
            descriptionKey: "manual.mixing.basics.objects.storage.description"
          }
        ]
      },
      {
        id: "first-mix",
        titleKey: "manual.mixing.basics.first-mix.title",
        steps: [
          "manual.mixing.basics.first-mix.one",
          "manual.mixing.basics.first-mix.two",
          "manual.mixing.basics.first-mix.three",
          "manual.mixing.basics.first-mix.four"
        ]
      },
      {
        id: "features",
        titleKey: "manual.mixing.basics.features.title",
        paragraphs: [
          "manual.mixing.basics.features.optional",
          "manual.mixing.basics.features.drafts",
          "manual.mixing.basics.features.offline"
        ]
      }
    ],
    related: ["ingredients", "calculator", "base-calculator"]
  },
  {
    id: "interface",
    icon: "interfaceScale",
    groupId: "start",
    titleKey: "manual.mixing.interface.title",
    leadKey: "manual.mixing.interface.lead",
    sections: [
      {
        id: "navigation",
        titleKey: "manual.mixing.interface.navigation.title",
        paragraphs: ["manual.mixing.interface.navigation.manual"],
        controls: [
          {
            labelKey: "manual.mixing.interface.navigation.tabs.label",
            descriptionKey: "manual.mixing.interface.navigation.tabs.description"
          },
          {
            labelKey: "manual.mixing.interface.navigation.drawer.label",
            descriptionKey: "manual.mixing.interface.navigation.drawer.description"
          },
          {
            labelKey: "manual.mixing.interface.navigation.undock.label",
            descriptionKey: "manual.mixing.interface.navigation.undock.description",
            icon: "detach"
          },
          {
            labelKey: "manual.mixing.interface.navigation.zoom.label",
            descriptionKey: "manual.mixing.interface.navigation.zoom.description",
            icon: "interfaceScale"
          }
        ]
      },
      {
        id: "tables",
        titleKey: "manual.mixing.interface.tables.title",
        paragraphs: ["manual.mixing.interface.tables.dates"],
        controls: [
          {
            labelKey: "manual.mixing.interface.tables.sort.label",
            descriptionKey: "manual.mixing.interface.tables.sort.description"
          },
          {
            labelKey: "manual.mixing.interface.tables.columns.label",
            descriptionKey: "manual.mixing.interface.tables.columns.description",
            icon: "columns"
          },
          {
            labelKey: "manual.mixing.interface.tables.width.label",
            descriptionKey: "manual.mixing.interface.tables.width.description",
            icon: "density"
          },
          {
            labelKey: "manual.mixing.interface.tables.selection.label",
            descriptionKey: "manual.mixing.interface.tables.selection.description"
          },
          {
            labelKey: "manual.mixing.interface.tables.context.label",
            descriptionKey: "manual.mixing.interface.tables.context.description"
          },
          {
            labelKey: "manual.mixing.interface.tables.paging.label",
            descriptionKey: "manual.mixing.interface.tables.paging.description"
          }
        ]
      },
      {
        id: "filters",
        titleKey: "manual.mixing.interface.filters.title",
        controls: [
          {
            labelKey: "manual.mixing.interface.filters.search.label",
            descriptionKey: "manual.mixing.interface.filters.search.description",
            icon: "search"
          },
          {
            labelKey: "manual.mixing.interface.filters.multi.label",
            descriptionKey: "manual.mixing.interface.filters.multi.description",
            icon: "aromaCategory"
          },
          {
            labelKey: "manual.mixing.interface.filters.stars.label",
            descriptionKey: "manual.mixing.interface.filters.stars.description",
            icon: "starFull"
          }
        ]
      },
      {
        id: "inputs",
        titleKey: "manual.mixing.interface.inputs.title",
        controls: [
          {
            labelKey: "manual.mixing.interface.inputs.numbers.label",
            descriptionKey: "manual.mixing.interface.inputs.numbers.description"
          },
          {
            labelKey: "manual.mixing.interface.inputs.hints.label",
            descriptionKey: "manual.mixing.interface.inputs.hints.description"
          },
          {
            labelKey: "manual.mixing.interface.inputs.clipboard.label",
            descriptionKey: "manual.mixing.interface.inputs.clipboard.description",
            icon: "copy"
          },
          {
            labelKey: "manual.mixing.interface.inputs.save.label",
            descriptionKey: "manual.mixing.interface.inputs.save.description",
            icon: "save"
          },
          {
            labelKey: "manual.mixing.interface.inputs.footer.label",
            descriptionKey: "manual.mixing.interface.inputs.footer.description"
          },
          {
            labelKey: "manual.mixing.interface.inputs.footer-actions.label",
            descriptionKey: "manual.mixing.interface.inputs.footer-actions.description"
          }
        ]
      }
    ],
    related: ["basics", "ingredients", "calculator"]
  },
  {
    id: "ingredients",
    groupId: "mixing",
    titleKey: "manual.mixing.ingredients.title",
    leadKey: "manual.mixing.ingredients.lead",
    sections: [
      {
        id: "add",
        titleKey: "manual.mixing.ingredients.add.title",
        steps: [
          "manual.mixing.ingredients.add.one",
          "manual.mixing.ingredients.add.two",
          "manual.mixing.ingredients.add.three"
        ]
      },
      {
        id: "identity",
        titleKey: "manual.mixing.ingredients.identity.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.identity.name.label",
            descriptionKey: "manual.mixing.ingredients.identity.name.description"
          },
          {
            labelKey: "manual.mixing.ingredients.identity.rating.label",
            descriptionKey: "manual.mixing.ingredients.identity.rating.description",
            icon: "starFull"
          },
          {
            labelKey: "manual.mixing.ingredients.identity.categories.label",
            descriptionKey: "manual.mixing.ingredients.identity.categories.description",
            icon: "aromaCategory"
          },
          {
            labelKey: "manual.mixing.ingredients.identity.tags.label",
            descriptionKey: "manual.mixing.ingredients.identity.tags.description",
            icon: "tags"
          }
        ]
      },
      {
        id: "types",
        titleKey: "manual.mixing.ingredients.types.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.types.flavor.label",
            descriptionKey: "manual.mixing.ingredients.types.flavor.description"
          },
          {
            labelKey: "manual.mixing.ingredients.types.nicotine.label",
            descriptionKey: "manual.mixing.ingredients.types.nicotine.description"
          },
          {
            labelKey: "manual.mixing.ingredients.types.pgvg.label",
            descriptionKey: "manual.mixing.ingredients.types.pgvg.description"
          }
        ]
      },
      {
        id: "composition",
        titleKey: "manual.mixing.ingredients.composition.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.composition.carrier.label",
            descriptionKey: "manual.mixing.ingredients.composition.carrier.description"
          },
          {
            labelKey: "manual.mixing.ingredients.composition.strength.label",
            descriptionKey: "manual.mixing.ingredients.composition.strength.description"
          },
          {
            labelKey: "manual.mixing.ingredients.composition.density.label",
            descriptionKey: "manual.mixing.ingredients.composition.density.description",
            icon: "densityRho"
          }
        ]
      },
      {
        id: "dosage",
        titleKey: "manual.mixing.ingredients.dosage.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.dosage.single.label",
            descriptionKey: "manual.mixing.ingredients.dosage.single.description"
          },
          {
            labelKey: "manual.mixing.ingredients.dosage.recommendation.label",
            descriptionKey: "manual.mixing.ingredients.dosage.recommendation.description"
          },
          {
            labelKey: "manual.mixing.ingredients.dosage.steep.label",
            descriptionKey: "manual.mixing.ingredients.dosage.steep.description",
            icon: "steepDays"
          },
          {
            labelKey: "manual.mixing.ingredients.dosage.atf.label",
            descriptionKey: "manual.mixing.ingredients.dosage.atf.description",
            icon: "statistics"
          }
        ],
        paragraphs: ["manual.mixing.ingredients.dosage.atf-meaning"]
      },
      {
        id: "stock",
        titleKey: "manual.mixing.ingredients.stock.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.stock.amount.label",
            descriptionKey: "manual.mixing.ingredients.stock.amount.description"
          },
          {
            labelKey: "manual.mixing.ingredients.stock.alarm.label",
            descriptionKey: "manual.mixing.ingredients.stock.alarm.description"
          },
          {
            labelKey: "manual.mixing.ingredients.stock.location.label",
            descriptionKey: "manual.mixing.ingredients.stock.location.description",
            icon: "storage"
          },
          {
            labelKey: "manual.mixing.ingredients.stock.packages.label",
            descriptionKey: "manual.mixing.ingredients.stock.packages.description",
            icon: "liquids"
          }
        ]
      },
      {
        id: "prices",
        titleKey: "manual.mixing.ingredients.prices.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.prices.cost.label",
            descriptionKey: "manual.mixing.ingredients.prices.cost.description",
            icon: "price"
          },
          {
            labelKey: "manual.mixing.ingredients.prices.purchase.label",
            descriptionKey: "manual.mixing.ingredients.prices.purchase.description"
          }
        ],
        paragraphs: ["manual.mixing.ingredients.prices.calculation"]
      },
      {
        id: "notes-links",
        titleKey: "manual.mixing.ingredients.notes-links.title",
        controls: [
          {
            labelKey: "manual.mixing.ingredients.notes-links.note.label",
            descriptionKey: "manual.mixing.ingredients.notes-links.note.description"
          },
          {
            labelKey: "manual.mixing.ingredients.notes-links.atf-link.label",
            descriptionKey: "manual.mixing.ingredients.notes-links.atf-link.description"
          },
          {
            labelKey: "manual.mixing.ingredients.notes-links.shop.label",
            descriptionKey: "manual.mixing.ingredients.notes-links.shop.description"
          }
        ]
      },
      {
        id: "actions",
        titleKey: "manual.mixing.ingredients.actions.title",
        paragraphs: ["manual.mixing.ingredients.actions.filters"],
        controls: [
          {
            labelKey: "manual.mixing.ingredients.actions.bulk.label",
            descriptionKey: "manual.mixing.ingredients.actions.bulk.description",
            icon: "edit"
          },
          {
            labelKey: "manual.mixing.ingredients.actions.shopping.label",
            descriptionKey: "manual.mixing.ingredients.actions.shopping.description",
            icon: "shopping"
          },
          {
            labelKey: "manual.mixing.ingredients.actions.map.label",
            descriptionKey: "manual.mixing.ingredients.actions.map.description",
            icon: "aromaMap"
          },
          {
            labelKey: "manual.mixing.ingredients.actions.exchange.label",
            descriptionKey: "manual.mixing.ingredients.actions.exchange.description",
            icon: "import"
          },
          {
            labelKey: "manual.mixing.ingredients.actions.delete.label",
            descriptionKey: "manual.mixing.ingredients.actions.delete.description",
            icon: "remove"
          }
        ]
      }
    ],
    related: ["basics", "interface", "calculator", "base-calculator", "labels"]
  },
  {
    id: "calculator",
    groupId: "mixing",
    titleKey: "manual.mixing.calculator.title",
    leadKey: "manual.mixing.calculator.lead",
    sections: [
      {
        id: "start",
        titleKey: "manual.mixing.calculator.start.title",
        steps: [
          "manual.mixing.calculator.start.target",
          "manual.mixing.calculator.start.sources",
          "manual.mixing.calculator.start.review",
          "manual.mixing.calculator.start.save"
        ]
      },
      {
        id: "targets",
        titleKey: "manual.mixing.calculator.targets.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.targets.amount.label",
            descriptionKey: "manual.mixing.calculator.targets.amount.description"
          },
          {
            labelKey: "manual.mixing.calculator.targets.nicotine.label",
            descriptionKey: "manual.mixing.calculator.targets.nicotine.description"
          },
          {
            labelKey: "manual.mixing.calculator.targets.ratio.label",
            descriptionKey: "manual.mixing.calculator.targets.ratio.description"
          }
        ]
      },
      {
        id: "recipe-data",
        titleKey: "manual.mixing.calculator.recipe-data.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.recipe-data.name.label",
            descriptionKey: "manual.mixing.calculator.recipe-data.name.description",
            icon: "recipeName"
          },
          {
            labelKey: "manual.mixing.calculator.recipe-data.picker.label",
            descriptionKey: "manual.mixing.calculator.recipe-data.picker.description",
            icon: "search"
          },
          {
            labelKey: "manual.mixing.calculator.recipe-data.rating.label",
            descriptionKey: "manual.mixing.calculator.recipe-data.rating.description",
            icon: "starFull"
          },
          {
            labelKey: "manual.mixing.calculator.recipe-data.steep.label",
            descriptionKey: "manual.mixing.calculator.recipe-data.steep.description",
            icon: "steepDays"
          },
          {
            labelKey: "manual.mixing.calculator.recipe-data.tags-categories.label",
            descriptionKey: "manual.mixing.calculator.recipe-data.tags-categories.description",
            icon: "tags"
          }
        ]
      },
      {
        id: "ingredient-rows",
        titleKey: "manual.mixing.calculator.ingredient-rows.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.ingredient-rows.selection.label",
            descriptionKey: "manual.mixing.calculator.ingredient-rows.selection.description"
          },
          {
            labelKey: "manual.mixing.calculator.ingredient-rows.kind.label",
            descriptionKey: "manual.mixing.calculator.ingredient-rows.kind.description"
          },
          {
            labelKey: "manual.mixing.calculator.ingredient-rows.percent.label",
            descriptionKey: "manual.mixing.calculator.ingredient-rows.percent.description"
          },
          {
            labelKey: "manual.mixing.calculator.ingredient-rows.add-remove.label",
            descriptionKey: "manual.mixing.calculator.ingredient-rows.add-remove.description",
            icon: "add"
          }
        ]
      },
      {
        id: "columns",
        titleKey: "manual.mixing.calculator.columns.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.columns.aroma.label",
            descriptionKey: "manual.mixing.calculator.columns.aroma.description"
          },
          {
            labelKey: "manual.mixing.calculator.columns.nicotine.label",
            descriptionKey: "manual.mixing.calculator.columns.nicotine.description"
          },
          {
            labelKey: "manual.mixing.calculator.columns.carrier.label",
            descriptionKey: "manual.mixing.calculator.columns.carrier.description"
          },
          {
            labelKey: "manual.mixing.calculator.columns.amounts.label",
            descriptionKey: "manual.mixing.calculator.columns.amounts.description"
          },
          {
            labelKey: "manual.mixing.calculator.columns.totals.label",
            descriptionKey: "manual.mixing.calculator.columns.totals.description",
            icon: "price"
          }
        ]
      },
      {
        id: "special-modes",
        titleKey: "manual.mixing.calculator.special-modes.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.special-modes.nicotine-only.label",
            descriptionKey: "manual.mixing.calculator.special-modes.nicotine-only.description"
          },
          {
            labelKey: "manual.mixing.calculator.special-modes.vpg-only.label",
            descriptionKey: "manual.mixing.calculator.special-modes.vpg-only.description"
          }
        ],
        paragraphs: ["manual.mixing.calculator.special-modes.conflicts"]
      },
      {
        id: "premix",
        titleKey: "manual.mixing.calculator.premix.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.premix.mode.label",
            descriptionKey: "manual.mixing.calculator.premix.mode.description"
          },
          {
            labelKey: "manual.mixing.calculator.premix.allow-nicotine.label",
            descriptionKey: "manual.mixing.calculator.premix.allow-nicotine.description"
          }
        ],
        paragraphs: ["manual.mixing.calculator.premix.stock"]
      },
      {
        id: "production",
        titleKey: "manual.mixing.calculator.production.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.production.save.label",
            descriptionKey: "manual.mixing.calculator.production.save.description",
            icon: "save"
          },
          {
            labelKey: "manual.mixing.calculator.production.automatic.label",
            descriptionKey: "manual.mixing.calculator.production.automatic.description"
          },
          {
            labelKey: "manual.mixing.calculator.production.steep-without-stock.label",
            descriptionKey: "manual.mixing.calculator.production.steep-without-stock.description",
            icon: "steepDays"
          },
          {
            labelKey: "manual.mixing.calculator.production.stock.label",
            descriptionKey: "manual.mixing.calculator.production.stock.description",
            icon: "ingredientInventory"
          }
        ],
        paragraphs: ["manual.mixing.calculator.production.packages"]
      },
      {
        id: "output-location",
        titleKey: "manual.mixing.calculator.output-location.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.output-location.container.label",
            descriptionKey: "manual.mixing.calculator.output-location.container.description",
            icon: "storage"
          },
          {
            labelKey: "manual.mixing.calculator.output-location.position.label",
            descriptionKey: "manual.mixing.calculator.output-location.position.description"
          }
        ]
      },
      {
        id: "notes",
        titleKey: "manual.mixing.calculator.notes.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.notes.text.label",
            descriptionKey: "manual.mixing.calculator.notes.text.description"
          },
          {
            labelKey: "manual.mixing.calculator.notes.toolbar.label",
            descriptionKey: "manual.mixing.calculator.notes.toolbar.description"
          },
          {
            labelKey: "manual.mixing.calculator.notes.styles.label",
            descriptionKey: "manual.mixing.calculator.notes.styles.description"
          },
          {
            labelKey: "manual.mixing.calculator.notes.size-case.label",
            descriptionKey: "manual.mixing.calculator.notes.size-case.description"
          },
          {
            labelKey: "manual.mixing.calculator.notes.list-clear.label",
            descriptionKey: "manual.mixing.calculator.notes.list-clear.description"
          },
          {
            labelKey: "manual.mixing.calculator.notes.html.label",
            descriptionKey: "manual.mixing.calculator.notes.html.description"
          }
        ],
        paragraphs: ["manual.mixing.calculator.notes.supported"]
      },
      {
        id: "rounding",
        titleKey: "manual.mixing.calculator.rounding.title",
        paragraphs: [
          "manual.mixing.calculator.rounding.exact",
          "manual.mixing.calculator.rounding.steps",
          "manual.mixing.calculator.rounding.stock"
        ]
      },
      {
        id: "reset-validation",
        titleKey: "manual.mixing.calculator.reset-validation.title",
        controls: [
          {
            labelKey: "manual.mixing.calculator.reset-validation.reset.label",
            descriptionKey: "manual.mixing.calculator.reset-validation.reset.description",
            icon: "reset"
          },
          {
            labelKey: "manual.mixing.calculator.reset-validation.name-error.label",
            descriptionKey: "manual.mixing.calculator.reset-validation.name-error.description"
          },
          {
            labelKey: "manual.mixing.calculator.reset-validation.invalid.label",
            descriptionKey: "manual.mixing.calculator.reset-validation.invalid.description"
          }
        ]
      }
    ],
    related: ["ingredients", "base-calculator", "interface", "basics"]
  },
  {
    id: "base-calculator",
    groupId: "mixing",
    titleKey: "manual.mixing.base-calculator.title",
    leadKey: "manual.mixing.base-calculator.lead",
    sections: [
      {
        id: "workflow",
        titleKey: "manual.mixing.base-calculator.workflow.title",
        steps: [
          "manual.mixing.base-calculator.workflow.identity",
          "manual.mixing.base-calculator.workflow.mode",
          "manual.mixing.base-calculator.workflow.target",
          "manual.mixing.base-calculator.workflow.save"
        ]
      },
      {
        id: "target",
        titleKey: "manual.mixing.base-calculator.target.title",
        controls: [
          {
            labelKey: "manual.mixing.base-calculator.target.volume.label",
            descriptionKey: "manual.mixing.base-calculator.target.volume.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.target.strength.label",
            descriptionKey: "manual.mixing.base-calculator.target.strength.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.target.carrier.label",
            descriptionKey: "manual.mixing.base-calculator.target.carrier.description"
          }
        ]
      },
      {
        id: "identity",
        titleKey: "manual.mixing.base-calculator.identity.title",
        controls: [
          {
            labelKey: "manual.mixing.base-calculator.identity.name.label",
            descriptionKey: "manual.mixing.base-calculator.identity.name.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.identity.manufacturer.label",
            descriptionKey: "manual.mixing.base-calculator.identity.manufacturer.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.identity.categories.label",
            descriptionKey: "manual.mixing.base-calculator.identity.categories.description",
            icon: "aromaCategory"
          },
          {
            labelKey: "manual.mixing.base-calculator.identity.tags.label",
            descriptionKey: "manual.mixing.base-calculator.identity.tags.description",
            icon: "tags"
          }
        ]
      },
      {
        id: "switches",
        titleKey: "manual.mixing.base-calculator.switches.title",
        controls: [
          {
            labelKey: "manual.mixing.base-calculator.switches.stock.label",
            descriptionKey: "manual.mixing.base-calculator.switches.stock.description",
            icon: "ingredientInventory"
          },
          {
            labelKey: "manual.mixing.base-calculator.switches.free.label",
            descriptionKey: "manual.mixing.base-calculator.switches.free.description"
          }
        ],
        paragraphs: ["manual.mixing.base-calculator.switches.manual"]
      },
      {
        id: "sources",
        titleKey: "manual.mixing.base-calculator.sources.title",
        controls: [
          {
            labelKey: "manual.mixing.base-calculator.sources.type.label",
            descriptionKey: "manual.mixing.base-calculator.sources.type.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.sources.composition.label",
            descriptionKey: "manual.mixing.base-calculator.sources.composition.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.sources.volume.label",
            descriptionKey: "manual.mixing.base-calculator.sources.volume.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.sources.weight.label",
            descriptionKey: "manual.mixing.base-calculator.sources.weight.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.sources.add-remove.label",
            descriptionKey: "manual.mixing.base-calculator.sources.add-remove.description",
            icon: "add"
          },
          {
            labelKey: "manual.mixing.base-calculator.sources.layout.label",
            descriptionKey: "manual.mixing.base-calculator.sources.layout.description",
            icon: "columns"
          }
        ]
      },
      {
        id: "result",
        titleKey: "manual.mixing.base-calculator.result.title",
        controls: [
          {
            labelKey: "manual.mixing.base-calculator.result.summary.label",
            descriptionKey: "manual.mixing.base-calculator.result.summary.description"
          },
          {
            labelKey: "manual.mixing.base-calculator.result.save.label",
            descriptionKey: "manual.mixing.base-calculator.result.save.description",
            icon: "save"
          },
          {
            labelKey: "manual.mixing.base-calculator.result.reset.label",
            descriptionKey: "manual.mixing.base-calculator.result.reset.description",
            icon: "reset"
          }
        ],
        paragraphs: [
          "manual.mixing.base-calculator.result.costs",
          "manual.mixing.base-calculator.result.conflicts"
        ]
      }
    ],
    related: ["ingredients", "calculator", "basics", "labels"]
  }
];
