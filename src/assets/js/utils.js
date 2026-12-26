/**
 * Quirky shared utilities
 * @namespace QuirkyUtils
 */
(function() {
    'use strict';

    window.QuirkyUtils = {
        /**
         * Execute callback when DOM is ready
         * @param {Function} fn - Callback to execute
         */
        domReady: function(fn) {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', fn);
            } else {
                fn();
            }
        },

        /**
         * Create a debounced version of a function
         * @param {Function} fn - Function to debounce
         * @param {number} delay - Delay in milliseconds
         * @returns {Function} Debounced function
         */
        debounce: function(fn, delay) {
            var timeout;
            return function() {
                var context = this;
                var args = arguments;
                clearTimeout(timeout);
                timeout = setTimeout(function() {
                    fn.apply(context, args);
                }, delay);
            };
        },

        /**
         * Filter items by search query matching multiple fields
         * @param {Array} items - Array of objects to filter
         * @param {string} query - Search query
         * @param {Array} fields - Field names to search in
         * @returns {Array} Filtered items
         */
        filterByQuery: function(items, query, fields) {
            if (!query || !query.trim()) return items.slice();

            var lowerQuery = query.toLowerCase().trim();
            return items.filter(function(item) {
                return fields.some(function(field) {
                    var value = item[field];
                    if (Array.isArray(value)) value = value.join(' ');
                    return (value || '').toLowerCase().indexOf(lowerQuery) !== -1;
                });
            });
        },

        /**
         * Highlight matching text with <mark> tags
         * @param {string} text - Text to highlight
         * @param {string} query - Search query
         * @returns {string} Text with highlights
         */
        highlightText: function(text, query) {
            if (!query || !text) return text;
            var terms = query.toLowerCase().split(/\s+/).filter(function(t) { return t.length > 0; });
            var result = text;
            terms.forEach(function(term) {
                var regex = new RegExp('(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
                result = result.replace(regex, '<mark>$1</mark>');
            });
            return result;
        },

        /**
         * Log a debug message (only when debug mode is enabled)
         * @param {string} message - Message to log
         */
        log: function(message) {
            if (window.QUIRKY_DEBUG) {
                console.log('[Quirky] ' + message);
            }
        },

        /**
         * Log an error message
         * @param {string} message - Error message to log
         */
        error: function(message) {
            console.error('[Quirky] ' + message);
        }
    };
})();
