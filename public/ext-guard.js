// Suppress third-party browser extension errors (e.g. MetaMask inpage.js).
// Kept as a file (not inline) so the Content-Security-Policy can forbid inline scripts.
      (function() {
        function isExtErr(msg, src, stack) {
          var s = ((msg || '') + ' ' + (src || '') + ' ' + (stack || '')).toLowerCase();
          return s.indexOf('metamask') !== -1 ||
                 s.indexOf('chrome-extension://') !== -1 ||
                 s.indexOf('moz-extension://') !== -1 ||
                 s.indexOf('failed to connect to metamask') !== -1;
        }
        window.addEventListener('unhandledrejection', function(e) {
          var r = e.reason || {};
          if (isExtErr(r.message || String(r), '', r.stack || '')) {
            e.preventDefault();
            if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          }
        });
        window.addEventListener('error', function(e) {
          var err = e.error || {};
          if (isExtErr(e.message, e.filename, err.stack || '')) {
            e.preventDefault();
            if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          }
        }, true);
      })();
    
