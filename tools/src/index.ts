/**
 * Open Fund Notice tools: read, validate, write and embed notice data.
 * Runs in the browser and in Node; no file leaves the machine.
 */
export * from "./model";
export { validateNotice, type Validation } from "./validate";
export { checkFile, checkPdf, checkText, type CheckResult, type PdfFacts } from "./read";
export { embedNotice, withOfnXmp, type EmbedOptions, type EmbedResult } from "./embed";
export { noticeToXml } from "./xml-write";
export { ofnXmlToJson, looksLikeOfnXml } from "./xml-read";
export { checkAgainstPage, amountsIn } from "./page";
export { readTemplate, ILPA_TYPES, type TemplateNotice, type TemplateDefaults } from "./template";
export { isValidIban, scanIbans, groupIban, normalizeIban } from "./iban";
