(function () {
  'use strict';

  var script = document.currentScript;
  function warn(message) {
    console.warn('Universal Converter embed: ' + message);
  }

  if (!script) {
    warn('Could not identify the loader script. Include it as a normal script element.');
    return;
  }

  var targetId = (script.getAttribute('data-target') || '').trim();
  if (!targetId) {
    warn('Missing required data-target attribute.');
    return;
  }

  var target = document.getElementById(targetId);
  if (!target) {
    warn('No element found for data-target="' + targetId + '".');
    return;
  }

  if (target.querySelector && target.querySelector('iframe[data-uc-embed="v1"]')) {
    warn('This target already contains a Universal Converter iframe; skipping duplicate loader.');
    return;
  }

  var loaderUrl;
  try {
    loaderUrl = new URL(script.src || script.getAttribute('src'), document.baseURI);
  } catch (error) {
    warn('The loader script URL is invalid.');
    return;
  }

  var localHttp = loaderUrl.protocol === 'http:' &&
    (loaderUrl.hostname === 'localhost' || loaderUrl.hostname === '127.0.0.1' || loaderUrl.hostname === '[::1]');
  if (loaderUrl.protocol !== 'https:' && !localHttp) {
    warn('The loader must be served over HTTPS (HTTP is allowed only on localhost for testing).');
    return;
  }

  var widgetUrl = new URL('/widget/', loaderUrl.origin);
  widgetUrl.searchParams.set('v', '5.1.0');

  var frame = document.createElement('iframe');
  frame.setAttribute('data-uc-embed', 'v1');
  frame.title = 'Unit converter from The Universal Converter';
  frame.src = widgetUrl.href;
  frame.width = '100%';
  frame.height = '900';
  frame.loading = 'lazy';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.scrolling = 'auto';
  frame.style.display = 'block';
  frame.style.width = '100%';
  frame.style.height = '900px';
  frame.style.maxWidth = '100%';
  frame.style.border = '0';
  frame.style.background = 'transparent';
  frame.setAttribute('aria-label', 'The Universal Converter unit conversion widget');

  target.appendChild(frame);
})();
