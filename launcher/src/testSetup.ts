import "@testing-library/jest-dom";

// Mock scrollIntoView in jsdom
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function () {};
}
