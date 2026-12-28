export const COLOR_THEME_STORAGE_KEY = 'besidka:color-theme'

/**
 * Runs in the head before the first paint. A cached public page has the same
 * HTML for everyone, so the names come from the copy in the browser. A page
 * that the server made for a person already has the attributes and wins. A
 * name that is not in color-themes.css changes nothing.
 */
export const COLOR_THEME_SCRIPT = [
  'try{(function(root,saved){',
  'if(!saved||root.hasAttribute("data-accent"))return;',
  'root.setAttribute("data-accent",saved[1]);',
  'root.setAttribute("data-neutral",saved[2])',
  '})(document.documentElement,/^([a-z]+) ([a-z]+)$/.exec(',
  `localStorage.getItem("${COLOR_THEME_STORAGE_KEY}")))}catch(_){}`,
].join('')
