import type { ManualChapter } from "./model";

export const settingsChapters: ManualChapter[] = [
  {
    id: "setup",
    icon: "userDatabase",
    groupId: "start",
    sections: [
      {
        id: "start",
        titleKey: "manual.settings.setup.start.title",
        controls: [
          {
            labelKey: "manual.settings.setup.start.c1.label",
            descriptionKey: "manual.settings.setup.start.c1.description"
          },
          {
            labelKey: "manual.settings.setup.start.c2.label",
            descriptionKey: "manual.settings.setup.start.c2.description",
            icon: "databaseFolder"
          },
          {
            labelKey: "manual.settings.setup.start.c3.label",
            descriptionKey: "manual.settings.setup.start.c3.description",
            icon: "userDatabase"
          }
        ],
        paragraphs: ["manual.settings.setup.start.p1", "manual.settings.setup.start.p2"]
      },
      {
        id: "create",
        titleKey: "manual.settings.setup.create.title",
        paragraphs: ["manual.settings.setup.create.p1"],
        controls: [
          {
            labelKey: "manual.settings.setup.create.c1.label",
            descriptionKey: "manual.settings.setup.create.c1.description"
          },
          {
            labelKey: "manual.settings.setup.create.c2.label",
            descriptionKey: "manual.settings.setup.create.c2.description",
            icon: "databaseEncrypt"
          },
          {
            labelKey: "manual.settings.setup.create.c3.label",
            descriptionKey: "manual.settings.setup.create.c3.description",
            icon: "totpAuthenticator"
          },
          {
            labelKey: "manual.settings.setup.create.c4.label",
            descriptionKey: "manual.settings.setup.create.c4.description"
          }
        ]
      },
      {
        id: "unlock",
        titleKey: "manual.settings.setup.unlock.title",
        steps: [
          "manual.settings.setup.unlock.step1",
          "manual.settings.setup.unlock.step2",
          "manual.settings.setup.unlock.step3"
        ]
      }
    ],
    titleKey: "manual.settings.setup.title",
    leadKey: "manual.settings.setup.lead",
    related: ["database", "security", "features", "appearance"]
  },
  {
    id: "appearance",
    icon: "appearanceTheme",
    groupId: "settings",
    sections: [
      {
        id: "display",
        titleKey: "manual.settings.appearance.display.title",
        controls: [
          {
            labelKey: "manual.settings.appearance.display.c1.label",
            descriptionKey: "manual.settings.appearance.display.c1.description",
            icon: "appearanceTheme"
          },
          {
            labelKey: "manual.settings.appearance.display.c2.label",
            descriptionKey: "manual.settings.appearance.display.c2.description",
            icon: "density"
          },
          {
            labelKey: "manual.settings.appearance.display.c3.label",
            descriptionKey: "manual.settings.appearance.display.c3.description",
            icon: "interfaceScale"
          },
          {
            labelKey: "manual.settings.appearance.display.c4.label",
            descriptionKey: "manual.settings.appearance.display.c4.description"
          }
        ]
      },
      {
        id: "tray",
        titleKey: "manual.settings.appearance.tray.title",
        controls: [
          {
            labelKey: "manual.settings.appearance.tray.c1.label",
            descriptionKey: "manual.settings.appearance.tray.c1.description",
            icon: "tray"
          },
          {
            labelKey: "manual.settings.appearance.tray.c2.label",
            descriptionKey: "manual.settings.appearance.tray.c2.description"
          },
          {
            labelKey: "manual.settings.appearance.tray.c3.label",
            descriptionKey: "manual.settings.appearance.tray.c3.description"
          }
        ],
        paragraphs: ["manual.settings.appearance.tray.p1"]
      },
      {
        id: "applications-menu",
        titleKey: "manual.settings.appearance.menu.title",
        paragraphs: ["manual.settings.appearance.menu.p1", "manual.settings.appearance.menu.p2"]
      },
      {
        id: "messages",
        titleKey: "manual.settings.appearance.messages.title",
        controls: [
          {
            labelKey: "manual.settings.appearance.messages.c1.label",
            descriptionKey: "manual.settings.appearance.messages.c1.description",
            icon: "notifications"
          }
        ],
        paragraphs: ["manual.settings.appearance.messages.p1"]
      }
    ],
    titleKey: "manual.settings.appearance.title",
    leadKey: "manual.settings.appearance.lead",
    related: ["language", "colors", "defaults", "security"]
  },
  {
    id: "language",
    icon: "languageTranslation",
    groupId: "settings",
    sections: [
      {
        id: "choose",
        titleKey: "manual.settings.language.choose.title",
        controls: [
          {
            labelKey: "manual.settings.language.choose.c1.label",
            descriptionKey: "manual.settings.language.choose.c1.description",
            icon: "languageTranslation"
          }
        ]
      },
      {
        id: "custom",
        titleKey: "manual.settings.language.custom.title",
        controls: [
          {
            labelKey: "manual.settings.language.custom.c1.label",
            descriptionKey: "manual.settings.language.custom.c1.description",
            icon: "import"
          },
          {
            labelKey: "manual.settings.language.custom.c2.label",
            descriptionKey: "manual.settings.language.custom.c2.description"
          },
          {
            labelKey: "manual.settings.language.custom.c3.label",
            descriptionKey: "manual.settings.language.custom.c3.description",
            icon: "export"
          }
        ]
      }
    ],
    titleKey: "manual.settings.language.title",
    leadKey: "manual.settings.language.lead",
    related: ["appearance", "backups"]
  },
  {
    id: "colors",
    icon: "appearanceTheme",
    groupId: "settings",
    sections: [
      {
        id: "meaning",
        titleKey: "manual.settings.colors.meaning.title",
        controls: [
          {
            labelKey: "manual.settings.colors.meaning.c1.label",
            descriptionKey: "manual.settings.colors.meaning.c1.description",
            icon: "reset"
          },
          {
            labelKey: "manual.settings.colors.meaning.c2.label",
            descriptionKey: "manual.settings.colors.meaning.c2.description",
            icon: "reset"
          },
          {
            labelKey: "manual.settings.colors.meaning.c3.label",
            descriptionKey: "manual.settings.colors.meaning.c3.description"
          },
          {
            labelKey: "manual.settings.colors.meaning.c4.label",
            descriptionKey: "manual.settings.colors.meaning.c4.description"
          },
          {
            labelKey: "manual.settings.colors.meaning.c5.label",
            descriptionKey: "manual.settings.colors.meaning.c5.description",
            icon: "reset"
          }
        ]
      }
    ],
    titleKey: "manual.settings.colors.title",
    leadKey: "manual.settings.colors.lead",
    related: ["appearance", "features"]
  },
  {
    id: "features",
    icon: "ingredientInventory",
    groupId: "settings",
    sections: [
      {
        id: "stock",
        titleKey: "manual.settings.features.stock.title",
        controls: [
          {
            labelKey: "manual.settings.features.stock.c1.label",
            descriptionKey: "manual.settings.features.stock.c1.description",
            icon: "ingredientInventory"
          },
          {
            labelKey: "manual.settings.features.stock.c2.label",
            descriptionKey: "manual.settings.features.stock.c2.description",
            icon: "tabStorage"
          },
          {
            labelKey: "manual.settings.features.stock.c3.label",
            descriptionKey: "manual.settings.features.stock.c3.description",
            icon: "tabStorage"
          }
        ],
        paragraphs: ["manual.settings.features.stock.p1", "manual.settings.features.stock.p2"]
      },
      {
        id: "analysis",
        titleKey: "manual.settings.features.analysis.title",
        controls: [
          {
            labelKey: "manual.settings.features.analysis.c1.label",
            descriptionKey: "manual.settings.features.analysis.c1.description",
            icon: "tabStatistics"
          },
          {
            labelKey: "manual.settings.features.analysis.c2.label",
            descriptionKey: "manual.settings.features.analysis.c2.description",
            icon: "tabAromaMap"
          }
        ]
      }
    ],
    titleKey: "manual.settings.features.title",
    leadKey: "manual.settings.features.lead",
    related: ["setup", "defaults", "reset"]
  },
  {
    id: "manufacturers",
    icon: "ingredients",
    groupId: "settings",
    sections: [
      {
        id: "list",
        titleKey: "manual.settings.manufacturers.list.title",
        controls: [
          {
            labelKey: "manual.settings.manufacturers.list.c1.label",
            descriptionKey: "manual.settings.manufacturers.list.c1.description",
            icon: "search"
          },
          {
            labelKey: "manual.settings.manufacturers.list.c2.label",
            descriptionKey: "manual.settings.manufacturers.list.c2.description"
          }
        ]
      },
      {
        id: "own",
        titleKey: "manual.settings.manufacturers.own.title",
        steps: ["manual.settings.manufacturers.own.step1", "manual.settings.manufacturers.own.step2"],
        controls: [
          {
            labelKey: "manual.settings.manufacturers.own.c1.label",
            descriptionKey: "manual.settings.manufacturers.own.c1.description",
            icon: "remove"
          }
        ]
      }
    ],
    titleKey: "manual.settings.manufacturers.title",
    leadKey: "manual.settings.manufacturers.lead",
    related: ["categories", "network"]
  },
  {
    id: "categories",
    icon: "aromaCategory",
    groupId: "settings",
    sections: [
      {
        id: "manage",
        titleKey: "manual.settings.categories.manage.title",
        controls: [
          {
            labelKey: "manual.settings.categories.manage.c1.label",
            descriptionKey: "manual.settings.categories.manage.c1.description",
            icon: "add"
          },
          {
            labelKey: "manual.settings.categories.manage.c2.label",
            descriptionKey: "manual.settings.categories.manage.c2.description",
            icon: "reset"
          }
        ]
      },
      {
        id: "icons",
        titleKey: "manual.settings.categories.icons.title",
        controls: [
          {
            labelKey: "manual.settings.categories.icons.c1.label",
            descriptionKey: "manual.settings.categories.icons.c1.description"
          },
          {
            labelKey: "manual.settings.categories.icons.c2.label",
            descriptionKey: "manual.settings.categories.icons.c2.description",
            icon: "import"
          },
          {
            labelKey: "manual.settings.categories.icons.c3.label",
            descriptionKey: "manual.settings.categories.icons.c3.description"
          }
        ]
      }
    ],
    titleKey: "manual.settings.categories.title",
    leadKey: "manual.settings.categories.lead",
    related: ["manufacturers", "reset"]
  },
  {
    id: "defaults",
    icon: "calculationAccuracy",
    groupId: "settings",
    sections: [
      {
        id: "accuracy",
        titleKey: "manual.settings.defaults.accuracy.title",
        controls: [
          {
            labelKey: "manual.settings.defaults.accuracy.c1.label",
            descriptionKey: "manual.settings.defaults.accuracy.c1.description"
          },
          {
            labelKey: "manual.settings.defaults.accuracy.c2.label",
            descriptionKey: "manual.settings.defaults.accuracy.c2.description",
            icon: "calculationAccuracy"
          }
        ]
      },
      {
        id: "targets",
        titleKey: "manual.settings.defaults.targets.title",
        controls: [
          {
            labelKey: "manual.settings.defaults.targets.c1.label",
            descriptionKey: "manual.settings.defaults.targets.c1.description",
            icon: "defaultBaseRatio"
          },
          {
            labelKey: "manual.settings.defaults.targets.c2.label",
            descriptionKey: "manual.settings.defaults.targets.c2.description",
            icon: "defaultNicotineRatio"
          },
          {
            labelKey: "manual.settings.defaults.targets.c3.label",
            descriptionKey: "manual.settings.defaults.targets.c3.description"
          }
        ]
      },
      {
        id: "density",
        titleKey: "manual.settings.defaults.density.title",
        controls: [
          {
            labelKey: "manual.settings.defaults.density.c1.label",
            descriptionKey: "manual.settings.defaults.density.c1.description",
            icon: "densityRho"
          },
          {
            labelKey: "manual.settings.defaults.density.c2.label",
            descriptionKey: "manual.settings.defaults.density.c2.description"
          }
        ],
        paragraphs: ["manual.settings.defaults.density.p1"]
      }
    ],
    titleKey: "manual.settings.defaults.title",
    leadKey: "manual.settings.defaults.lead",
    related: ["features", "colors"]
  },
  {
    id: "database",
    icon: "userDatabase",
    groupId: "data",
    sections: [
      {
        id: "location",
        titleKey: "manual.settings.database.location.title",
        controls: [
          {
            labelKey: "manual.settings.database.location.c1.label",
            descriptionKey: "manual.settings.database.location.c1.description",
            icon: "copy"
          },
          {
            labelKey: "manual.settings.database.location.c2.label",
            descriptionKey: "manual.settings.database.location.c2.description",
            icon: "databaseFolder"
          },
          {
            labelKey: "manual.settings.database.location.c3.label",
            descriptionKey: "manual.settings.database.location.c3.description",
            icon: "userDatabase"
          }
        ],
        paragraphs: ["manual.settings.database.location.p1"]
      },
      {
        id: "name",
        titleKey: "manual.settings.database.name.title",
        controls: [
          {
            labelKey: "manual.settings.database.name.c1.label",
            descriptionKey: "manual.settings.database.name.c1.description"
          }
        ]
      }
    ],
    titleKey: "manual.settings.database.title",
    leadKey: "manual.settings.database.lead",
    related: ["setup", "security", "backups", "reset"]
  },
  {
    id: "security",
    icon: "databaseEncrypt",
    groupId: "data",
    sections: [
      {
        id: "password",
        titleKey: "manual.settings.security.password.title",
        controls: [
          {
            labelKey: "manual.settings.security.password.c1.label",
            descriptionKey: "manual.settings.security.password.c1.description",
            icon: "databaseEncrypt"
          },
          {
            labelKey: "manual.settings.security.password.c2.label",
            descriptionKey: "manual.settings.security.password.c2.description",
            icon: "databaseDecrypt"
          }
        ],
        paragraphs: ["manual.settings.security.password.p1"]
      },
      {
        id: "totp",
        titleKey: "manual.settings.security.totp.title",
        steps: [
          "manual.settings.security.totp.step1",
          "manual.settings.security.totp.step2",
          "manual.settings.security.totp.step3"
        ],
        controls: [
          {
            labelKey: "manual.settings.security.totp.c1.label",
            descriptionKey: "manual.settings.security.totp.c1.description",
            icon: "totpAuthenticator"
          }
        ],
        paragraphs: ["manual.settings.security.totp.p1"]
      },
      {
        id: "factor",
        titleKey: "manual.settings.security.factor.title",
        controls: [
          {
            labelKey: "manual.settings.security.factor.c1.label",
            descriptionKey: "manual.settings.security.factor.c1.description"
          },
          {
            labelKey: "manual.settings.security.factor.c2.label",
            descriptionKey: "manual.settings.security.factor.c2.description",
            icon: "keyfile"
          },
          {
            labelKey: "manual.settings.security.factor.c3.label",
            descriptionKey: "manual.settings.security.factor.c3.description",
            icon: "fido"
          },
          {
            labelKey: "manual.settings.security.factor.c4.label",
            descriptionKey: "manual.settings.security.factor.c4.description",
            icon: "openpgp"
          },
          {
            labelKey: "manual.settings.security.factor.portable.label",
            descriptionKey: "manual.settings.security.factor.portable.description"
          },
          {
            labelKey: "manual.settings.security.factor.c5.label",
            descriptionKey: "manual.settings.security.factor.c5.description"
          },
          {
            labelKey: "manual.settings.security.factor.c6.label",
            descriptionKey: "manual.settings.security.factor.c6.description"
          }
        ],
        paragraphs: ["manual.settings.security.factor.p1"]
      },
      {
        id: "lock",
        titleKey: "manual.settings.security.lock.title",
        controls: [
          {
            labelKey: "manual.settings.security.lock.c1.label",
            descriptionKey: "manual.settings.security.lock.c1.description",
            icon: "footerLock"
          }
        ]
      }
    ],
    titleKey: "manual.settings.security.title",
    leadKey: "manual.settings.security.lead",
    related: ["setup", "appearance", "database", "backups"]
  },
  {
    id: "backups",
    icon: "backup",
    groupId: "data",
    sections: [
      {
        id: "create",
        titleKey: "manual.settings.backups.create.title",
        controls: [
          {
            labelKey: "manual.settings.backups.create.zip.label",
            descriptionKey: "manual.settings.backups.create.zip.description"
          },
          {
            labelKey: "manual.settings.backups.create.c1.label",
            descriptionKey: "manual.settings.backups.create.c1.description",
            icon: "backup"
          },
          {
            labelKey: "manual.settings.backups.create.c2.label",
            descriptionKey: "manual.settings.backups.create.c2.description"
          }
        ],
        paragraphs: ["manual.settings.backups.create.p1", "manual.settings.backups.create.p2"]
      },
      {
        id: "restore",
        titleKey: "manual.settings.backups.restore.title",
        steps: ["manual.settings.backups.restore.step1", "manual.settings.backups.restore.step2"],
        controls: [
          {
            labelKey: "manual.settings.backups.restore.c1.label",
            descriptionKey: "manual.settings.backups.restore.c1.description",
            icon: "remove"
          }
        ],
        paragraphs: ["manual.settings.backups.restore.p1"]
      }
    ],
    titleKey: "manual.settings.backups.title",
    leadKey: "manual.settings.backups.lead",
    related: ["database", "security", "reset"]
  },
  {
    id: "reset",
    icon: "reset",
    groupId: "data",
    sections: [
      {
        id: "choose",
        titleKey: "manual.settings.reset.choose.title",
        controls: [
          {
            labelKey: "manual.settings.reset.choose.c1.label",
            descriptionKey: "manual.settings.reset.choose.c1.description"
          },
          {
            labelKey: "manual.settings.reset.choose.c2.label",
            descriptionKey: "manual.settings.reset.choose.c2.description"
          },
          {
            labelKey: "manual.settings.reset.choose.c3.label",
            descriptionKey: "manual.settings.reset.choose.c3.description"
          },
          {
            labelKey: "manual.settings.reset.choose.prices.label",
            descriptionKey: "manual.settings.reset.choose.prices.description"
          },
          {
            labelKey: "manual.settings.reset.choose.c4.label",
            descriptionKey: "manual.settings.reset.choose.c4.description",
            icon: "starFull"
          },
          {
            labelKey: "manual.settings.reset.choose.c5.label",
            descriptionKey: "manual.settings.reset.choose.c5.description"
          }
        ]
      },
      {
        id: "confirm",
        titleKey: "manual.settings.reset.confirm.title",
        steps: ["manual.settings.reset.confirm.step1", "manual.settings.reset.confirm.step2"]
      }
    ],
    titleKey: "manual.settings.reset.title",
    leadKey: "manual.settings.reset.lead",
    related: ["backups", "features"]
  },
  {
    id: "network",
    icon: "networkAccess",
    groupId: "settings",
    sections: [
      {
        id: "permission",
        titleKey: "manual.settings.network.permission.title",
        controls: [
          {
            labelKey: "manual.settings.network.permission.c1.label",
            descriptionKey: "manual.settings.network.permission.c1.description",
            icon: "networkAccess"
          }
        ]
      },
      {
        id: "atf",
        titleKey: "manual.settings.network.atf.title",
        paragraphs: ["manual.settings.network.atf.p1", "manual.settings.network.atf.p2"],
        controls: [
          {
            labelKey: "manual.settings.network.atf.c1.label",
            descriptionKey: "manual.settings.network.atf.c1.description"
          },
          {
            labelKey: "manual.settings.network.atf.c2.label",
            descriptionKey: "manual.settings.network.atf.c2.description"
          },
          {
            labelKey: "manual.settings.network.atf.c3.label",
            descriptionKey: "manual.settings.network.atf.c3.description"
          },
          {
            labelKey: "manual.settings.network.atf.c4.label",
            descriptionKey: "manual.settings.network.atf.c4.description"
          }
        ]
      },
      {
        id: "updates",
        titleKey: "manual.settings.network.updates.title",
        controls: [
          {
            labelKey: "manual.settings.network.updates.c1.label",
            descriptionKey: "manual.settings.network.updates.c1.description",
            icon: "appUpdate"
          },
          {
            labelKey: "manual.settings.network.updates.c2.label",
            descriptionKey: "manual.settings.network.updates.c2.description"
          },
          {
            labelKey: "manual.settings.network.updates.c3.label",
            descriptionKey: "manual.settings.network.updates.c3.description"
          },
          {
            labelKey: "manual.settings.network.updates.flatpak.label",
            descriptionKey: "manual.settings.network.updates.flatpak.description",
            icon: "updateBell"
          },
          {
            labelKey: "manual.settings.network.updates.tar.label",
            descriptionKey: "manual.settings.network.updates.tar.description",
            icon: "updateBell"
          },
          {
            labelKey: "manual.settings.network.updates.cancel.label",
            descriptionKey: "manual.settings.network.updates.cancel.description"
          }
        ],
        paragraphs: ["manual.settings.network.updates.p1"]
      }
    ],
    titleKey: "manual.settings.network.title",
    leadKey: "manual.settings.network.lead",
    related: ["features", "manufacturers", "debug", "backups"]
  },
  {
    id: "debug",
    icon: "debugBug",
    groupId: "settings",
    sections: [
      {
        id: "logs",
        titleKey: "manual.settings.debug.logs.title",
        controls: [
          {
            labelKey: "manual.settings.debug.logs.c1.label",
            descriptionKey: "manual.settings.debug.logs.c1.description",
            icon: "debugBug"
          },
          {
            labelKey: "manual.settings.debug.logs.c2.label",
            descriptionKey: "manual.settings.debug.logs.c2.description",
            icon: "copy"
          },
          {
            labelKey: "manual.settings.debug.logs.c3.label",
            descriptionKey: "manual.settings.debug.logs.c3.description"
          }
        ]
      },
      {
        id: "report",
        titleKey: "manual.settings.debug.report.title",
        steps: [
          "manual.settings.debug.report.step1",
          "manual.settings.debug.report.step2",
          "manual.settings.debug.report.step3"
        ],
        paragraphs: ["manual.settings.debug.report.p1"]
      }
    ],
    titleKey: "manual.settings.debug.title",
    leadKey: "manual.settings.debug.lead",
    related: ["network"]
  }
];
