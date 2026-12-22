import {
  getAriaExpanded as getAriaExpandedState,
  getElementAccessibleDescription as getAccessibleDescription,
  getElementAccessibleNameText,
  kAriaCheckedRoles,
  kAriaExpandedRoles,
  kAriaLevelRoles,
  kAriaPressedRoles,
  kAriaSelectedRoles,
} from './roleUtils'

export function getAriaCheckedRoles() {
  return [...kAriaCheckedRoles]
}

export function getAriaExpandedRoles() {
  return [...kAriaExpandedRoles]
}

export function getAriaLevelRoles() {
  return [...kAriaLevelRoles]
}

export function getAriaPressedRoles() {
  return [...kAriaPressedRoles]
}

export function getAriaSelectedRoles() {
  return [...kAriaSelectedRoles]
}

// Playwright's internal helpers return richer values than what we expose publicly.
export function getAriaExpanded(element: Element): boolean | 'none' {
  return getAriaExpandedState(element) ?? 'none'
}

export function getElementAccessibleName(
  element: Element,
  includeHidden: boolean
): string {
  return getElementAccessibleNameText(element, includeHidden)
}

export function getElementAccessibleDescription(
  element: Element,
  includeHidden: boolean
): string {
  return getAccessibleDescription(element, includeHidden).text
}

export {
  getAriaRole,
  getAriaChecked,
  getAriaDisabled,
  getAriaLabelledByElements,
  getAriaLevel,
  getAriaPressed,
  getAriaSelected,
  getAriaInvalid,
  getElementAccessibleErrorMessage,
} from './roleUtils'
export { isElementVisible } from './domUtils'
export { beginAriaCaches, endAriaCaches } from './roleUtils'
export { cssEscape } from './stringUtils'
