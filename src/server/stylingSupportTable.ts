// Written by scripts/styling-support.ts (do not edit by hand).
import type { StylingSupportEntry } from './stylingShared.js'

export const STYLING_SUPPORT_MEASURED_WITH: Record<string, string | null> = {
  "mermaid": "11.17.2",
  "mermaid_cli": "11.17.1",
  "layout_elk": "0.2.3"
}

// Other first-line keywords measured to give the same results as the keyword they point to.
export const STYLING_SUPPORT_ALIASES: Record<string, string> = {
  "graph": "flowchart",
  "classDiagram-v2": "classDiagram",
  "stateDiagram": "stateDiagram-v2",
  "xychart": "xychart-beta",
  "sankey": "sankey-beta",
  "requirementdiagram": "requirementDiagram",
  "C4Container": "C4Context",
  "C4Component": "C4Context",
  "C4Dynamic": "C4Context",
  "C4Deployment": "C4Context",
  "block": "block-beta",
  "packet": "packet-beta",
  "treemap": "treemap-beta",
  "ishikawa": "ishikawa-beta",
  "Ishikawa-beta": "ishikawa-beta",
  "Ishikawa": "ishikawa-beta"
}

export const STYLING_SUPPORT: Record<string, StylingSupportEntry> = {
  "flowchart": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <node> fill:..,stroke:..",
      "diagram_config": "flowchart.nodeSpacing, flowchart.rankSpacing"
    }
  },
  "flowchart-elk": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "no_effect"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <node> fill:..,stroke:..",
      "diagram_config": "flowchart.nodeSpacing, flowchart.rankSpacing"
    }
  },
  "sequenceDiagram": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <participant> fill:..",
      "diagram_config": "sequence.actorMargin"
    }
  },
  "classDiagram": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <class> fill:..,stroke:.. (the class name must be ASCII; a non-ASCII name is a parse error)",
      "diagram_config": "class.padding"
    }
  },
  "stateDiagram-v2": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "classDef <name> fill:..,stroke:.. + <state>:::<name> (`class <state> <name>` is a parse error for a non-ASCII state name)",
      "diagram_config": "state.nodeSpacing, state.rankSpacing"
    }
  },
  "erDiagram": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <entity> fill:..,stroke:..",
      "diagram_config": "er.nodeSpacing, er.rankSpacing"
    }
  },
  "gantt": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <task> fill:..",
      "diagram_config": "gantt.barHeight"
    }
  },
  "pie": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <slice> fill:..",
      "diagram_config": "pie.textPosition"
    }
  },
  "journey": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <section> fill:..",
      "diagram_config": "journey.width, journey.taskMargin"
    }
  },
  "gitGraph": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <branch> fill:..",
      "diagram_config": "gitGraph.showBranches, gitGraph.rotateCommitLabel"
    }
  },
  "mindmap": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <node> fill:..",
      "diagram_config": "mindmap.padding, mindmap.maxNodeWidth"
    }
  },
  "timeline": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <period> fill:..",
      "diagram_config": "timeline.width, timeline.padding"
    }
  },
  "quadrantChart": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "rejected",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "classDef <name> color: .. + <point>:::<name>",
      "diagram_config": "quadrantChart.chartWidth, quadrantChart.chartHeight"
    }
  },
  "xychart-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <series> fill:..",
      "diagram_config": "xyChart.width, xyChart.height"
    }
  },
  "sankey-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <node> fill:..",
      "diagram_config": "sankey.width, sankey.showValues"
    }
  },
  "requirementDiagram": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "no_effect"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <requirement> fill:..,stroke:..",
      "diagram_config": "requirement.rect_min_width, requirement.rect_padding, requirement.fontSize"
    }
  },
  "C4Context": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "UpdateElementStyle(<element>, $bgColor=.., $borderColor=..) (C4's own syntax; it has no classDef / style)",
      "diagram_config": "c4.c4ShapeMargin"
    }
  },
  "block-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <block> fill:..,stroke:..",
      "diagram_config": "block.padding"
    }
  },
  "packet-beta": {
    "tools": {
      "theme_variables": "no_effect",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <field> fill:..",
      "diagram_config": "packet.bitWidth, packet.rowHeight"
    }
  },
  "kanban": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "no_effect",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <card> fill:..",
      "diagram_config": "kanban.sectionWidth"
    }
  },
  "architecture-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <service> fill:..",
      "diagram_config": "architecture.iconSize"
    }
  },
  "radar-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <curve> fill:..",
      "diagram_config": "radar.width, radar.height"
    }
  },
  "treemap-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "classDef <name> fill:..,stroke:..; + \"<leaf>\": <value>:::<name>",
      "diagram_config": "treemap.padding, treemap.diagramPadding"
    }
  },
  "treeView-beta": {
    "tools": {
      "theme_variables": "no_effect",
      "theme_css": "works",
      "class_def_style": "no_effect",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <entry> fill:..",
      "diagram_config": "treeView.rowIndent, treeView.paddingY"
    }
  },
  "ishikawa-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "no_effect",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <cause> fill:..",
      "diagram_config": "ishikawa.diagramPadding"
    }
  },
  "venn-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <set> fill:..",
      "diagram_config": "venn.width, venn.height"
    }
  },
  "wardley-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "no_effect",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "no_effect"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <component> fill:..",
      "diagram_config": "wardley-beta.width, wardley-beta.showGrid"
    }
  },
  "cynefin-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <domain> fill:..",
      "diagram_config": "cynefin.width, cynefin.showDomainDescriptions"
    }
  },
  "eventmodeling": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "rejected",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <frame> fill:..",
      "diagram_config": "eventmodeling.padding"
    }
  },
  "swimlane-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "works",
      "html_label": "works",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "works",
      "line_width": "works"
    },
    "tried": {
      "class_def_style": "style <node> fill:..,stroke:..",
      "diagram_config": "flowchart.nodeSpacing, flowchart.rankSpacing"
    }
  },
  "railroad-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <rule> fill:..",
      "diagram_config": "railroad.padding, railroad.arcRadius"
    }
  },
  "railroad-ebnf-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <rule> fill:..",
      "diagram_config": "railroad.padding, railroad.arcRadius"
    }
  },
  "railroad-abnf-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <rule> fill:..",
      "diagram_config": "railroad.padding, railroad.arcRadius"
    }
  },
  "railroad-peg-beta": {
    "tools": {
      "theme_variables": "works",
      "theme_css": "works",
      "class_def_style": "rejected",
      "html_label": "no_effect",
      "diagram_config": "works"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <rule> fill:..",
      "diagram_config": "railroad.padding, railroad.arcRadius"
    }
  },
  "zenuml": {
    "tools": {
      "theme_variables": "no_effect",
      "theme_css": "no_effect",
      "class_def_style": "no_effect",
      "html_label": "no_effect",
      "diagram_config": "not_available"
    },
    "recipe": {
      "corner_radius": "no_effect",
      "line_width": "no_effect"
    },
    "tried": {
      "class_def_style": "style <participant> fill:..",
      "diagram_config": null
    }
  }
}
