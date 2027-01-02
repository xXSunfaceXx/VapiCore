import type { ManualChapter } from "./model";

export const libraryChapters: ManualChapter[] = [
  {
    id: "recipes",
    groupId: "library",
    sections: [
      {
        id: "find",
        titleKey: "manual.library.recipes.find.title",
        controls: [
          {
            labelKey: "manual.library.recipes.find.c1.label",
            descriptionKey: "manual.library.recipes.find.c1.description",
            icon: "search"
          },
          {
            labelKey: "manual.library.recipes.find.c2.label",
            descriptionKey: "manual.library.recipes.find.c2.description",
            icon: "starFull"
          },
          {
            labelKey: "manual.library.recipes.find.c3.label",
            descriptionKey: "manual.library.recipes.find.c3.description"
          },
          {
            labelKey: "manual.library.recipes.find.c4.label",
            descriptionKey: "manual.library.recipes.find.c4.description",
            icon: "columns"
          }
        ]
      },
      {
        id: "actions",
        titleKey: "manual.library.recipes.actions.title",
        controls: [
          {
            labelKey: "manual.library.recipes.actions.c1.label",
            descriptionKey: "manual.library.recipes.actions.c1.description"
          },
          {
            labelKey: "manual.library.recipes.actions.c2.label",
            descriptionKey: "manual.library.recipes.actions.c2.description",
            icon: "info"
          },
          {
            labelKey: "manual.library.recipes.actions.c3.label",
            descriptionKey: "manual.library.recipes.actions.c3.description",
            icon: "calculator"
          },
          {
            labelKey: "manual.library.recipes.actions.c4.label",
            descriptionKey: "manual.library.recipes.actions.c4.description",
            icon: "remix"
          },
          {
            labelKey: "manual.library.recipes.actions.c5.label",
            descriptionKey: "manual.library.recipes.actions.c5.description",
            icon: "shopping"
          },
          {
            labelKey: "manual.library.recipes.actions.c6.label",
            descriptionKey: "manual.library.recipes.actions.c6.description",
            icon: "remove"
          }
        ]
      },
      {
        id: "production",
        titleKey: "manual.library.recipes.production.title",
        controls: [
          {
            labelKey: "manual.library.recipes.production.c1.label",
            descriptionKey: "manual.library.recipes.production.c1.description"
          },
          {
            labelKey: "manual.library.recipes.production.c2.label",
            descriptionKey: "manual.library.recipes.production.c2.description"
          },
          {
            labelKey: "manual.library.recipes.production.c3.label",
            descriptionKey: "manual.library.recipes.production.c3.description"
          }
        ]
      },
      {
        id: "separate",
        titleKey: "manual.library.recipes.separate.title",
        paragraphs: ["manual.library.recipes.separate.p1"]
      }
    ],
    related: ["premixes", "liquids", "labels", "shopping", "exchange", "aroma-map"],
    titleKey: "manual.library.recipes.title",
    leadKey: "manual.library.recipes.lead"
  },
  {
    id: "premixes",
    groupId: "library",
    sections: [
      {
        id: "manage",
        titleKey: "manual.library.premixes.manage.title",
        controls: [
          {
            labelKey: "manual.library.premixes.manage.c1.label",
            descriptionKey: "manual.library.premixes.manage.c1.description"
          },
          {
            labelKey: "manual.library.premixes.manage.c2.label",
            descriptionKey: "manual.library.premixes.manage.c2.description",
            icon: "liquids"
          },
          {
            labelKey: "manual.library.premixes.manage.c3.label",
            descriptionKey: "manual.library.premixes.manage.c3.description"
          }
        ]
      },
      {
        id: "dilute",
        titleKey: "manual.library.premixes.dilute.title",
        controls: [
          {
            labelKey: "manual.library.premixes.dilute.c1.label",
            descriptionKey: "manual.library.premixes.dilute.c1.description",
            icon: "remix"
          },
          {
            labelKey: "manual.library.premixes.dilute.c2.label",
            descriptionKey: "manual.library.premixes.dilute.c2.description"
          },
          {
            labelKey: "manual.library.premixes.dilute.c3.label",
            descriptionKey: "manual.library.premixes.dilute.c3.description"
          },
          {
            labelKey: "manual.library.premixes.dilute.c4.label",
            descriptionKey: "manual.library.premixes.dilute.c4.description"
          },
          {
            labelKey: "manual.library.premixes.dilute.c5.label",
            descriptionKey: "manual.library.premixes.dilute.c5.description"
          },
          {
            labelKey: "manual.library.premixes.dilute.c6.label",
            descriptionKey: "manual.library.premixes.dilute.c6.description"
          }
        ]
      }
    ],
    related: ["recipes", "liquids", "labels", "packages", "statistics"],
    titleKey: "manual.library.premixes.title",
    leadKey: "manual.library.premixes.lead"
  },
  {
    id: "liquids",
    groupId: "library",
    sections: [
      {
        id: "find",
        titleKey: "manual.library.liquids.find.title",
        controls: [
          {
            labelKey: "manual.library.liquids.find.c1.label",
            descriptionKey: "manual.library.liquids.find.c1.description"
          },
          {
            labelKey: "manual.library.liquids.find.c2.label",
            descriptionKey: "manual.library.liquids.find.c2.description"
          },
          {
            labelKey: "manual.library.liquids.find.c3.label",
            descriptionKey: "manual.library.liquids.find.c3.description"
          }
        ]
      },
      {
        id: "details",
        titleKey: "manual.library.liquids.details.title",
        controls: [
          {
            labelKey: "manual.library.liquids.details.c1.label",
            descriptionKey: "manual.library.liquids.details.c1.description"
          },
          {
            labelKey: "manual.library.liquids.details.c2.label",
            descriptionKey: "manual.library.liquids.details.c2.description",
            icon: "steepDays"
          },
          {
            labelKey: "manual.library.liquids.details.c3.label",
            descriptionKey: "manual.library.liquids.details.c3.description",
            icon: "storage"
          },
          {
            labelKey: "manual.library.liquids.details.c4.label",
            descriptionKey: "manual.library.liquids.details.c4.description"
          },
          {
            labelKey: "manual.library.liquids.details.c5.label",
            descriptionKey: "manual.library.liquids.details.c5.description"
          }
        ]
      }
    ],
    related: ["recipes", "premixes", "labels", "packages", "storage", "statistics"],
    titleKey: "manual.library.liquids.title",
    leadKey: "manual.library.liquids.lead"
  },
  {
    id: "labels",
    icon: "tabLabels",
    groupId: "library",
    titleKey: "manual.library.labels.title",
    leadKey: "manual.library.labels.lead",
    sections: [
      {
        id: "source",
        titleKey: "manual.library.labels.source.title",
        paragraphs: [
          "manual.library.labels.source.p1",
          "manual.library.labels.source.p2",
          "manual.library.labels.source.p3"
        ]
      },
      {
        id: "batches",
        titleKey: "manual.library.labels.batches.title",
        paragraphs: [
          "manual.library.labels.batches.p1",
          "manual.library.labels.batches.p2",
          "manual.library.labels.batches.p3"
        ]
      },
      {
        id: "format",
        titleKey: "manual.library.labels.format.title",
        paragraphs: ["manual.library.labels.format.p1", "manual.library.labels.format.p2"]
      },
      {
        id: "edit",
        titleKey: "manual.library.labels.edit.title",
        paragraphs: [
          "manual.library.labels.edit.p1",
          "manual.library.labels.edit.p2",
          "manual.library.labels.edit.p3"
        ]
      },
      {
        id: "qr",
        titleKey: "manual.library.labels.qr.title",
        paragraphs: [
          "manual.library.labels.qr.p1",
          "manual.library.labels.qr.p2",
          "manual.library.labels.qr.p3"
        ]
      },
      {
        id: "templates",
        titleKey: "manual.library.labels.templates.title",
        paragraphs: ["manual.library.labels.templates.p1"],
        controls: [
          {
            labelKey: "manual.library.labels.templates.save.label",
            descriptionKey: "manual.library.labels.templates.save.description",
            icon: "save"
          },
          {
            labelKey: "manual.library.labels.templates.copy.label",
            descriptionKey: "manual.library.labels.templates.copy.description"
          },
          {
            labelKey: "manual.library.labels.templates.delete.label",
            descriptionKey: "manual.library.labels.templates.delete.description"
          }
        ]
      },
      {
        id: "print",
        titleKey: "manual.library.labels.print.title",
        paragraphs: ["manual.library.labels.print.p1", "manual.library.labels.print.p2"],
        steps: [
          "manual.library.labels.print.s1",
          "manual.library.labels.print.s2",
          "manual.library.labels.print.s3"
        ]
      }
    ],
    related: ["ingredients", "recipes", "premixes", "liquids", "base-calculator", "packages"]
  },
  {
    id: "packages",
    icon: "liquids",
    iconContext: true,
    groupId: "library",
    sections: [
      {
        id: "details",
        titleKey: "manual.library.packages.details.title",
        paragraphs: ["manual.library.packages.details.rows", "manual.library.packages.details.stock"]
      },
      {
        id: "fields",
        titleKey: "manual.library.packages.fields.title",
        paragraphs: ["manual.library.packages.fields.p1"],
        controls: [
          {
            labelKey: "manual.library.packages.fields.c1.label",
            descriptionKey: "manual.library.packages.fields.c1.description",
            icon: "add"
          },
          {
            labelKey: "manual.library.packages.fields.c2.label",
            descriptionKey: "manual.library.packages.fields.c2.description"
          },
          {
            labelKey: "manual.library.packages.fields.c3.label",
            descriptionKey: "manual.library.packages.fields.c3.description",
            icon: "storage"
          },
          {
            labelKey: "manual.library.packages.fields.c4.label",
            descriptionKey: "manual.library.packages.fields.c4.description"
          },
          {
            labelKey: "manual.library.packages.fields.c5.label",
            descriptionKey: "manual.library.packages.fields.c5.description"
          }
        ]
      },
      {
        id: "order",
        titleKey: "manual.library.packages.order.title",
        controls: [
          {
            labelKey: "manual.library.packages.order.c1.label",
            descriptionKey: "manual.library.packages.order.c1.description"
          },
          {
            labelKey: "manual.library.packages.order.c2.label",
            descriptionKey: "manual.library.packages.order.c2.description"
          },
          {
            labelKey: "manual.library.packages.order.c3.label",
            descriptionKey: "manual.library.packages.order.c3.description",
            icon: "remove"
          }
        ],
        paragraphs: ["manual.library.packages.order.p1"]
      }
    ],
    related: ["storage", "shopping", "premixes", "liquids", "labels"],
    titleKey: "manual.library.packages.title",
    leadKey: "manual.library.packages.lead"
  },
  {
    id: "storage",
    groupId: "library",
    sections: [
      {
        id: "containers",
        titleKey: "manual.library.storage.containers.title",
        controls: [
          {
            labelKey: "manual.library.storage.containers.c1.label",
            descriptionKey: "manual.library.storage.containers.c1.description",
            icon: "add"
          },
          {
            labelKey: "manual.library.storage.containers.c2.label",
            descriptionKey: "manual.library.storage.containers.c2.description"
          },
          {
            labelKey: "manual.library.storage.containers.textColor.label",
            descriptionKey: "manual.library.storage.containers.textColor.description",
            icon: "reset"
          },
          {
            labelKey: "manual.library.storage.containers.c3.label",
            descriptionKey: "manual.library.storage.containers.c3.description",
            icon: "search"
          },
          {
            labelKey: "manual.library.storage.containers.c4.label",
            descriptionKey: "manual.library.storage.containers.c4.description",
            icon: "remove"
          }
        ]
      },
      {
        id: "assign",
        titleKey: "manual.library.storage.assign.title",
        steps: [
          "manual.library.storage.assign.step1",
          "manual.library.storage.assign.step2",
          "manual.library.storage.assign.step3"
        ]
      }
    ],
    related: ["packages", "shopping", "exchange"],
    titleKey: "manual.library.storage.title",
    leadKey: "manual.library.storage.lead"
  },
  {
    id: "shopping",
    groupId: "library",
    sections: [
      {
        id: "list",
        titleKey: "manual.library.shopping.list.title",
        controls: [
          {
            labelKey: "manual.library.shopping.list.c1.label",
            descriptionKey: "manual.library.shopping.list.c1.description"
          },
          {
            labelKey: "manual.library.shopping.list.c2.label",
            descriptionKey: "manual.library.shopping.list.c2.description",
            icon: "add"
          },
          {
            labelKey: "manual.library.shopping.list.c3.label",
            descriptionKey: "manual.library.shopping.list.c3.description",
            icon: "search"
          },
          {
            labelKey: "manual.library.shopping.list.c4.label",
            descriptionKey: "manual.library.shopping.list.c4.description"
          },
          {
            labelKey: "manual.library.shopping.list.c5.label",
            descriptionKey: "manual.library.shopping.list.c5.description",
            icon: "remove"
          }
        ]
      },
      {
        id: "details",
        titleKey: "manual.library.shopping.details.title",
        controls: [
          {
            labelKey: "manual.library.shopping.details.c1.label",
            descriptionKey: "manual.library.shopping.details.c1.description",
            icon: "edit"
          },
          {
            labelKey: "manual.library.shopping.details.c2.label",
            descriptionKey: "manual.library.shopping.details.c2.description",
            icon: "price"
          },
          {
            labelKey: "manual.library.shopping.details.c3.label",
            descriptionKey: "manual.library.shopping.details.c3.description"
          }
        ]
      },
      {
        id: "intake",
        titleKey: "manual.library.shopping.intake.title",
        controls: [
          {
            labelKey: "manual.library.shopping.intake.c1.label",
            descriptionKey: "manual.library.shopping.intake.c1.description",
            icon: "shopping"
          },
          {
            labelKey: "manual.library.shopping.intake.c2.label",
            descriptionKey: "manual.library.shopping.intake.c2.description"
          },
          {
            labelKey: "manual.library.shopping.intake.c3.label",
            descriptionKey: "manual.library.shopping.intake.c3.description"
          },
          {
            labelKey: "manual.library.shopping.intake.c4.label",
            descriptionKey: "manual.library.shopping.intake.c4.description"
          },
          {
            labelKey: "manual.library.shopping.intake.c5.label",
            descriptionKey: "manual.library.shopping.intake.c5.description"
          },
          {
            labelKey: "manual.library.shopping.intake.c6.label",
            descriptionKey: "manual.library.shopping.intake.c6.description"
          }
        ]
      }
    ],
    related: ["recipes", "packages", "storage", "exchange", "statistics"],
    titleKey: "manual.library.shopping.title",
    leadKey: "manual.library.shopping.lead"
  },
  {
    id: "exchange",
    icon: "import",
    groupId: "data",
    sections: [
      {
        id: "sources",
        titleKey: "manual.library.exchange.sources.title",
        controls: [
          {
            labelKey: "manual.library.exchange.sources.c1.label",
            descriptionKey: "manual.library.exchange.sources.c1.description",
            icon: "import"
          },
          {
            labelKey: "manual.library.exchange.sources.c2.label",
            descriptionKey: "manual.library.exchange.sources.c2.description"
          },
          {
            labelKey: "manual.library.exchange.sources.c3.label",
            descriptionKey: "manual.library.exchange.sources.c3.description"
          },
          {
            labelKey: "manual.library.exchange.sources.c4.label",
            descriptionKey: "manual.library.exchange.sources.c4.description"
          },
          {
            labelKey: "manual.library.exchange.sources.c5.label",
            descriptionKey: "manual.library.exchange.sources.c5.description"
          },
          {
            labelKey: "manual.library.exchange.sources.c6.label",
            descriptionKey: "manual.library.exchange.sources.c6.description"
          }
        ]
      },
      {
        id: "preview",
        titleKey: "manual.library.exchange.preview.title",
        controls: [
          {
            labelKey: "manual.library.exchange.preview.c1.label",
            descriptionKey: "manual.library.exchange.preview.c1.description"
          },
          {
            labelKey: "manual.library.exchange.preview.c2.label",
            descriptionKey: "manual.library.exchange.preview.c2.description"
          },
          {
            labelKey: "manual.library.exchange.preview.c3.label",
            descriptionKey: "manual.library.exchange.preview.c3.description"
          },
          {
            labelKey: "manual.library.exchange.preview.c4.label",
            descriptionKey: "manual.library.exchange.preview.c4.description"
          },
          {
            labelKey: "manual.library.exchange.preview.c5.label",
            descriptionKey: "manual.library.exchange.preview.c5.description"
          },
          {
            labelKey: "manual.library.exchange.preview.c6.label",
            descriptionKey: "manual.library.exchange.preview.c6.description"
          }
        ]
      },
      {
        id: "templates",
        titleKey: "manual.library.exchange.templates.title",
        controls: [
          {
            labelKey: "manual.library.exchange.templates.c1.label",
            descriptionKey: "manual.library.exchange.templates.c1.description"
          },
          {
            labelKey: "manual.library.exchange.templates.c2.label",
            descriptionKey: "manual.library.exchange.templates.c2.description"
          }
        ],
        paragraphs: ["manual.library.exchange.templates.p1"],
        steps: [
          "manual.library.exchange.templates.step1",
          "manual.library.exchange.templates.step2",
          "manual.library.exchange.templates.step3"
        ]
      },
      {
        id: "ingredient-columns",
        titleKey: "manual.library.exchange.ingredient-columns.title",
        controls: [
          {
            labelKey: "manual.library.exchange.ingredient-columns.c1.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c1.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c2.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c2.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c3.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c3.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c4.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c4.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c5.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c5.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c6.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c6.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c7.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c7.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c8.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c8.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c9.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c9.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c10.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c10.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c11.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c11.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c12.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c12.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c13.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c13.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c14.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c14.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c15.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c15.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c16.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c16.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c17.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c17.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c18.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c18.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c19.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c19.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c20.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c20.description"
          },
          {
            labelKey: "manual.library.exchange.ingredient-columns.c21.label",
            descriptionKey: "manual.library.exchange.ingredient-columns.c21.description"
          }
        ],
        paragraphs: ["manual.library.exchange.ingredient-columns.p1"]
      },
      {
        id: "template-storage",
        titleKey: "manual.library.exchange.template-storage.title",
        controls: [
          {
            labelKey: "manual.library.exchange.template-storage.c1.label",
            descriptionKey: "manual.library.exchange.template-storage.c1.description"
          },
          {
            labelKey: "manual.library.exchange.template-storage.c2.label",
            descriptionKey: "manual.library.exchange.template-storage.c2.description"
          },
          {
            labelKey: "manual.library.exchange.template-storage.c3.label",
            descriptionKey: "manual.library.exchange.template-storage.c3.description"
          }
        ]
      },
      {
        id: "recipe-template",
        titleKey: "manual.library.exchange.recipe-template.title",
        controls: [
          {
            labelKey: "manual.library.exchange.recipe-template.c1.label",
            descriptionKey: "manual.library.exchange.recipe-template.c1.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c2.label",
            descriptionKey: "manual.library.exchange.recipe-template.c2.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c3.label",
            descriptionKey: "manual.library.exchange.recipe-template.c3.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c4.label",
            descriptionKey: "manual.library.exchange.recipe-template.c4.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c5.label",
            descriptionKey: "manual.library.exchange.recipe-template.c5.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c6.label",
            descriptionKey: "manual.library.exchange.recipe-template.c6.description"
          },
          {
            labelKey: "manual.library.exchange.recipe-template.c7.label",
            descriptionKey: "manual.library.exchange.recipe-template.c7.description"
          }
        ],
        paragraphs: ["manual.library.exchange.recipe-template.p1"]
      },
      {
        id: "export",
        titleKey: "manual.library.exchange.export.title",
        controls: [
          {
            labelKey: "manual.library.exchange.export.c1.label",
            descriptionKey: "manual.library.exchange.export.c1.description",
            icon: "export"
          },
          {
            labelKey: "manual.library.exchange.export.c2.label",
            descriptionKey: "manual.library.exchange.export.c2.description"
          },
          {
            labelKey: "manual.library.exchange.export.c3.label",
            descriptionKey: "manual.library.exchange.export.c3.description"
          },
          {
            labelKey: "manual.library.exchange.export.c4.label",
            descriptionKey: "manual.library.exchange.export.c4.description"
          },
          {
            labelKey: "manual.library.exchange.export.c5.label",
            descriptionKey: "manual.library.exchange.export.c5.description",
            icon: "exportQr"
          },
          {
            labelKey: "manual.library.exchange.export.c6.label",
            descriptionKey: "manual.library.exchange.export.c6.description",
            icon: "exportQr"
          }
        ],
        paragraphs: ["manual.library.exchange.export.p1", "manual.library.exchange.export.direct"]
      }
    ],
    related: ["recipes", "shopping", "storage", "packages", "atf"],
    titleKey: "manual.library.exchange.title",
    leadKey: "manual.library.exchange.lead"
  },
  {
    id: "statistics",
    groupId: "analysis",
    sections: [
      {
        id: "period",
        titleKey: "manual.library.statistics.period.title",
        controls: [
          {
            labelKey: "manual.library.statistics.period.c1.label",
            descriptionKey: "manual.library.statistics.period.c1.description"
          },
          {
            labelKey: "manual.library.statistics.period.c2.label",
            descriptionKey: "manual.library.statistics.period.c2.description"
          },
          {
            labelKey: "manual.library.statistics.period.c4.label",
            descriptionKey: "manual.library.statistics.period.c4.description"
          },
          {
            labelKey: "manual.library.statistics.period.c5.label",
            descriptionKey: "manual.library.statistics.period.c5.description",
            icon: "export"
          }
        ]
      },
      {
        id: "production",
        titleKey: "manual.library.statistics.production.title",
        controls: [
          {
            labelKey: "manual.library.statistics.production.c1.label",
            descriptionKey: "manual.library.statistics.production.c1.description"
          },
          {
            labelKey: "manual.library.statistics.production.c2.label",
            descriptionKey: "manual.library.statistics.production.c2.description"
          },
          {
            labelKey: "manual.library.statistics.production.c3.label",
            descriptionKey: "manual.library.statistics.production.c3.description"
          },
          {
            labelKey: "manual.library.statistics.production.c4.label",
            descriptionKey: "manual.library.statistics.production.c4.description"
          },
          {
            labelKey: "manual.library.statistics.production.c5.label",
            descriptionKey: "manual.library.statistics.production.c5.description"
          },
          {
            labelKey: "manual.library.statistics.production.c6.label",
            descriptionKey: "manual.library.statistics.production.c6.description"
          }
        ]
      },
      {
        id: "costs",
        titleKey: "manual.library.statistics.costs.title",
        controls: [
          {
            labelKey: "manual.library.statistics.costs.c1.label",
            descriptionKey: "manual.library.statistics.costs.c1.description"
          },
          {
            labelKey: "manual.library.statistics.costs.c2.label",
            descriptionKey: "manual.library.statistics.costs.c2.description"
          },
          {
            labelKey: "manual.library.statistics.costs.c3.label",
            descriptionKey: "manual.library.statistics.costs.c3.description"
          },
          {
            labelKey: "manual.library.statistics.costs.c4.label",
            descriptionKey: "manual.library.statistics.costs.c4.description"
          }
        ]
      },
      {
        id: "empty",
        titleKey: "manual.library.statistics.empty.title",
        paragraphs: ["manual.library.statistics.empty.p1"]
      }
    ],
    related: ["shopping", "premixes", "liquids", "aroma-map"],
    titleKey: "manual.library.statistics.title",
    leadKey: "manual.library.statistics.lead"
  },
  {
    id: "aroma-map",
    groupId: "analysis",
    sections: [
      {
        id: "start",
        titleKey: "manual.library.aroma-map.start.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.start.c1.label",
            descriptionKey: "manual.library.aroma-map.start.c1.description"
          },
          {
            labelKey: "manual.library.aroma-map.start.c2.label",
            descriptionKey: "manual.library.aroma-map.start.c2.description",
            icon: "aromaMap"
          },
          {
            labelKey: "manual.library.aroma-map.start.c3.label",
            descriptionKey: "manual.library.aroma-map.start.c3.description"
          },
          {
            labelKey: "manual.library.aroma-map.start.c4.label",
            descriptionKey: "manual.library.aroma-map.start.c4.description"
          }
        ]
      },
      {
        id: "filters",
        titleKey: "manual.library.aroma-map.filters.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.filters.c1.label",
            descriptionKey: "manual.library.aroma-map.filters.c1.description"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c2.label",
            descriptionKey: "manual.library.aroma-map.filters.c2.description",
            icon: "starFull"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c3.label",
            descriptionKey: "manual.library.aroma-map.filters.c3.description",
            icon: "tags"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c4.label",
            descriptionKey: "manual.library.aroma-map.filters.c4.description"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c5.label",
            descriptionKey: "manual.library.aroma-map.filters.c5.description",
            icon: "aromaCategory"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c6.label",
            descriptionKey: "manual.library.aroma-map.filters.c6.description",
            icon: "aromaCategory"
          },
          {
            labelKey: "manual.library.aroma-map.filters.c7.label",
            descriptionKey: "manual.library.aroma-map.filters.c7.description"
          }
        ]
      },
      {
        id: "combine",
        titleKey: "manual.library.aroma-map.combine.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.combine.c1.label",
            descriptionKey: "manual.library.aroma-map.combine.c1.description"
          },
          {
            labelKey: "manual.library.aroma-map.combine.c2.label",
            descriptionKey: "manual.library.aroma-map.combine.c2.description"
          }
        ],
        paragraphs: ["manual.library.aroma-map.combine.p1"]
      },
      {
        id: "exclude",
        titleKey: "manual.library.aroma-map.exclude.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.exclude.c1.label",
            descriptionKey: "manual.library.aroma-map.exclude.c1.description"
          },
          {
            labelKey: "manual.library.aroma-map.exclude.c2.label",
            descriptionKey: "manual.library.aroma-map.exclude.c2.description"
          }
        ]
      },
      {
        id: "views",
        titleKey: "manual.library.aroma-map.views.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.views.c1.label",
            descriptionKey: "manual.library.aroma-map.views.c1.description"
          },
          {
            labelKey: "manual.library.aroma-map.views.c2.label",
            descriptionKey: "manual.library.aroma-map.views.c2.description"
          },
          {
            labelKey: "manual.library.aroma-map.views.c3.label",
            descriptionKey: "manual.library.aroma-map.views.c3.description"
          },
          {
            labelKey: "manual.library.aroma-map.views.c4.label",
            descriptionKey: "manual.library.aroma-map.views.c4.description",
            icon: "reset"
          },
          {
            labelKey: "manual.library.aroma-map.views.c5.label",
            descriptionKey: "manual.library.aroma-map.views.c5.description"
          }
        ]
      },
      {
        id: "details",
        titleKey: "manual.library.aroma-map.details.title",
        controls: [
          {
            labelKey: "manual.library.aroma-map.details.c1.label",
            descriptionKey: "manual.library.aroma-map.details.c1.description",
            icon: "info"
          },
          {
            labelKey: "manual.library.aroma-map.details.c2.label",
            descriptionKey: "manual.library.aroma-map.details.c2.description"
          },
          {
            labelKey: "manual.library.aroma-map.details.c3.label",
            descriptionKey: "manual.library.aroma-map.details.c3.description"
          }
        ],
        paragraphs: ["manual.library.aroma-map.details.p1"]
      }
    ],
    related: ["recipes", "statistics", "atf", "exchange"],
    titleKey: "manual.library.aroma-map.title",
    leadKey: "manual.library.aroma-map.lead"
  },
  {
    id: "atf",
    icon: "statistics",
    iconContext: true,
    groupId: "data",
    sections: [
      {
        id: "catalogue",
        titleKey: "manual.library.atf.catalogue.title",
        controls: [
          {
            labelKey: "manual.library.atf.catalogue.c1.label",
            descriptionKey: "manual.library.atf.catalogue.c1.description"
          },
          {
            labelKey: "manual.library.atf.catalogue.c2.label",
            descriptionKey: "manual.library.atf.catalogue.c2.description"
          },
          {
            labelKey: "manual.library.atf.catalogue.c3.label",
            descriptionKey: "manual.library.atf.catalogue.c3.description"
          }
        ],
        paragraphs: ["manual.library.atf.catalogue.p1"]
      },
      {
        id: "identity",
        titleKey: "manual.library.atf.identity.title",
        controls: [
          {
            labelKey: "manual.library.atf.identity.c1.label",
            descriptionKey: "manual.library.atf.identity.c1.description"
          },
          {
            labelKey: "manual.library.atf.identity.c2.label",
            descriptionKey: "manual.library.atf.identity.c2.description"
          }
        ]
      },
      {
        id: "curve",
        titleKey: "manual.library.atf.curve.title",
        controls: [
          {
            labelKey: "manual.library.atf.curve.c1.label",
            descriptionKey: "manual.library.atf.curve.c1.description",
            icon: "statistics"
          },
          {
            labelKey: "manual.library.atf.curve.c2.label",
            descriptionKey: "manual.library.atf.curve.c2.description"
          },
          {
            labelKey: "manual.library.atf.curve.c3.label",
            descriptionKey: "manual.library.atf.curve.c3.description"
          },
          {
            labelKey: "manual.library.atf.curve.c4.label",
            descriptionKey: "manual.library.atf.curve.c4.description"
          },
          {
            labelKey: "manual.library.atf.curve.c5.label",
            descriptionKey: "manual.library.atf.curve.c5.description"
          },
          {
            labelKey: "manual.library.atf.curve.c6.label",
            descriptionKey: "manual.library.atf.curve.c6.description"
          }
        ]
      }
    ],
    related: ["exchange", "shopping", "aroma-map", "statistics"],
    titleKey: "manual.library.atf.title",
    leadKey: "manual.library.atf.lead"
  }
];
