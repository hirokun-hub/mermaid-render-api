export enum WarningCode {
  UnknownKey = 'unknown_key',
  LockedSettingOverrideIgnored = 'locked_setting_override_ignored',
  PrototypePollutionAttempt = 'prototype_pollution_attempt',
  SvgOnlyOptionInPng = 'svg_only_option_in_png',
  ThemeCssRejected = 'theme_css_rejected',
  ScaleIgnoredForSvg = 'scale_ignored_for_svg',
  PngScaleReduced = 'png_scale_reduced',
  FontNotInstalled = 'font_not_installed',
  HideTitleNoEffect = 'hide_title_no_effect',
  HideTitleUnsupportedFormat = 'hide_title_unsupported_format',
  OptionIgnoredInCliMode = 'option_ignored_in_cli_mode'
}

export interface Warning {
  code: WarningCode
  detail: Record<string, unknown>
}

export class WarningCollector {
  private readonly warnings: Warning[] = []

  add(code: WarningCode, detail: Record<string, unknown> = {}): void {
    this.warnings.push({ code, detail })
  }

  /** Current warnings without removing them. */
  list(): Warning[] {
    return [...this.warnings]
  }

  drain(): Warning[] {
    return this.warnings.splice(0)
  }
}
