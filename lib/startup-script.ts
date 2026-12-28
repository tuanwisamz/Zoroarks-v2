export const THEME_KEY = "zoroarks-theme";

/**
 * Runs before the first paint, so the page never flashes in the wrong theme
 * and phones never see the app. It must stay small and free of imports.
 */
export const startupScript = `(function () {
  var root = document.documentElement;
  try {
    if (localStorage.getItem("${THEME_KEY}") === "dark") root.dataset.theme = "dark";
  } catch (error) {}
  var agent = navigator.userAgent;
  var hint = navigator.userAgentData;
  var phone = (hint && hint.mobile) || /Android|iPhone|iPod|iPad|Mobile/i.test(agent);
  var tabletAsMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (phone || tabletAsMac) root.dataset.device = "mobile";
})();`;
