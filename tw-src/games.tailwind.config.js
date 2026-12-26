const violet = {50:'#f5f3ff',100:'#ede9fe',200:'#ddd6fe',300:'#c4b5fd',400:'#a78bfa',500:'#a855f7',600:'#9333ea',700:'#7e22ce',800:'#6b21a8',900:'#581c87'};
module.exports = {
  "theme": {
    "extend": {
      "colors": { "amber": violet, "yellow": violet, "orange": violet },
      "fontFamily": {
        "sans": [
          "Inter",
          "sans-serif"
        ],
        "display": [
          "Space Grotesk",
          "sans-serif"
        ],
        "mono": [
          "JetBrains Mono",
          "monospace"
        ]
      }
    }
  },
  "content": [
    "./games/*.html"
  ]
};
