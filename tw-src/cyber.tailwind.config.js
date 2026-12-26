module.exports = Object.assign({
      darkMode: 'class',
      theme: {
        extend: {
          fontFamily: {
            sans: ['Inter', 'system-ui', 'sans-serif'],
            mono: ['JetBrains Mono', 'monospace'],
          },
          colors: {
            obsidian: '#07090F',
            slatepanel: '#0D111A',
            elevated: '#131926',
            cyanpulse: '#00F0FF',
            violetglow: '#A855F7',
            bull: '#02C076',
            bear: '#F6465D',
          },
        },
      },
    }, { content: ['./cyber.html'] });
