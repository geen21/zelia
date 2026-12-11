import assert from 'node:assert/strict'

export async function assertSharedUX(page) {
  const issues = await page.evaluate(() => {
    const problems = []
    const root = document.querySelector('.zelia-ui')
    if (!root || document.querySelectorAll('.zelia-ui').length !== 1) return ['Expected one shared theme']
    const surface = root.dataset.uiSurface
    if (!['public', 'auth', 'orientation', 'student', 'partner', 'admin'].includes(surface)) {
      problems.push(`Unknown UI surface: ${surface}`)
    }
    if (document.querySelectorAll('link[data-legacy-style]').length) problems.push('Legacy stylesheets loaded at runtime')
    if (document.documentElement.scrollWidth > innerWidth + 1) problems.push('Document overflow')
    const appMain = root.querySelector('.zelia-app-main main')
    if (appMain && appMain.scrollWidth > appMain.clientWidth + 1) problems.push('Student content overflow')
    const style = getComputedStyle(root)
    if (style.backgroundColor !== 'rgb(251, 248, 243)') problems.push('Theme background')
    if (!style.fontFamily.startsWith('"Bricolage Grotesque"')) problems.push('Theme body font')
    if (innerWidth >= 1024 && ['public', 'student'].includes(surface)) {
      for (const container of root.querySelectorAll(
        '.public-header__nav, .public-footer__container, .zelia-home-container, .metier-container, ' +
        '.fp-page .container, .blog-page .container, .parents-section, .school-section, .equipe-container, .dash-home, .dz-page, ' +
        '.results-page, .formation-explorer, .tool-experience, .outils-page, .n4-page, .n17-page'
      )) {
        const box = container.getBoundingClientRect()
        const viewportWidth = container.closest('.zelia-app-main') ? appMain.clientWidth : document.documentElement.clientWidth
        const viewportLeft = container.closest('.zelia-app-main') ? appMain.getBoundingClientRect().left : 0
        const maxWidth = container.closest('.home-faq') ? 810 : Infinity
        const expectedWidth = Math.min(viewportWidth * .9, maxWidth)
        const expectedLeft = viewportLeft + (viewportWidth - expectedWidth) / 2
        if (box.width && (Math.abs(box.width - expectedWidth) > 1 || Math.abs(box.left - expectedLeft) > 1)) {
          problems.push(`Desktop content width and centering: ${container.className} (${box.width}px at ${box.left}px, expected ${expectedWidth}px at ${expectedLeft}px)`)
        }
      }
      if (innerWidth >= 1201 && ['partner', 'admin'].includes(surface)) {
        const workspaceMain = root.querySelector('.sp-main, .bo-main')
        if (workspaceMain) {
          const appearance = getComputedStyle(workspaceMain)
          const expectedPadding = workspaceMain.parentElement.clientWidth * .05
          if (Math.abs(parseFloat(appearance.paddingLeft) - expectedPadding) > 1 ||
              Math.abs(parseFloat(appearance.paddingRight) - expectedPadding) > 1) {
            problems.push(`Desktop workspace gutters must be 5% on each side: ${workspaceMain.className}`)
          }
        }
      }
      for (const wrapper of root.querySelectorAll('.zelia-topbar-inner, .zelia-app-content')) {
        const appearance = getComputedStyle(wrapper)
        const expectedPadding = wrapper.parentElement.clientWidth * .05
        if (Math.abs(parseFloat(appearance.paddingLeft) - expectedPadding) > 1 ||
            Math.abs(parseFloat(appearance.paddingRight) - expectedPadding) > 1) {
          problems.push(`Desktop app gutters must be 5% on each side: ${wrapper.className}`)
        }
      }
    }
    for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const appearance = getComputedStyle(heading)
      if (appearance.textTransform !== 'none') problems.push(`Heading case: ${heading.className}`)
      if (!appearance.fontFamily.startsWith('"Bricolage Grotesque"')) {
        problems.push(`Heading font: ${heading.className}`)
      }
    }
    const hardOffsetShadow = (boxShadow) => boxShadow !== 'none' && boxShadow
      .split(/,(?![^(]*\))/u)
      .some((shadow) => {
        if (shadow.includes('inset')) return false
        const lengths = shadow.match(/-?\d+(?:\.\d+)?px/gu) || []
        const blurIndex = lengths.length >= 4 ? lengths.length - 2 : lengths.length - 1
        return lengths.length >= 3 && Number.parseFloat(lengths[blurIndex]) === 0
      })
    for (const surfaceElement of root.querySelectorAll(
      '.zelia-card, [class*="-card"], [class*="-panel"], [class*="-tile"], ' +
      '.bo-metric, .bo-table-wrap, .sp-dialog, .bo-drawer, .zelia-button, .public-header__cta'
    )) {
      if (hardOffsetShadow(getComputedStyle(surfaceElement).boxShadow)) {
        problems.push(`Soft shadow: ${surfaceElement.className}`)
      }
    }
    const legacyColors = new Set([
      'rgb(193, 255, 114)', 'rgb(246, 143, 255)', 'rgb(17, 24, 39)',
      'rgb(31, 41, 55)', 'rgb(75, 85, 99)', 'rgb(107, 114, 128)',
      'rgb(156, 163, 175)', 'rgb(209, 213, 219)', 'rgb(229, 231, 235)',
      'rgb(243, 244, 246)', 'rgb(249, 250, 251)', 'rgb(14, 165, 233)',
      'rgb(3, 105, 161)', 'rgb(99, 102, 241)', 'rgb(190, 24, 93)'
    ])
    for (const element of root.querySelectorAll('*')) {
      const appearance = getComputedStyle(element)
      for (const property of ['color', 'backgroundColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'fill', 'stroke']) {
        if (legacyColors.has(appearance[property])) {
          problems.push(`Legacy palette: ${element.className || element.tagName} ${property}`)
        }
      }
    }
    for (const cover of root.querySelectorAll('.blog-cover__insight')) {
      const top = cover.querySelector('.blog-cover__insight-top')?.getBoundingClientRect()
      const value = cover.querySelector('.blog-cover__value')?.getBoundingClientRect()
      const label = cover.querySelector('.blog-cover__insight-label')?.getBoundingClientRect()
      if (cover.scrollWidth > cover.clientWidth + 1 || cover.scrollHeight > cover.clientHeight + 1) {
        problems.push('Blog cover overflow')
      }
      if (top && value && top.bottom > value.top + 1) problems.push('Blog cover header overlaps value')
      if (value && label && value.bottom > label.top + 1) problems.push('Blog cover value overlaps label')
    }
    for (const button of root.querySelectorAll(
      '.zelia-button, .public-header__cta, .login-submit, .login-google, ' +
      '.primary-action, .secondary-action, .fp-btn, .metier-button, .zp-button, ' +
      '.tool-primary, .tool-secondary, .results-cta, .formation-lead-cta, .niv5-submit-btn, .n17-generate-btn, .n17-add-btn'
    )) {
      const box = button.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const appearance = getComputedStyle(button)
      if (box.height < 47.5 || box.width < 43.5) {
        problems.push(`Touch target: ${button.className} (${box.width.toFixed(1)}x${box.height.toFixed(1)})`)
      }
      if (appearance.borderRadius !== '999px' || appearance.borderTopWidth !== '2px' ||
          appearance.fontSize !== '14px' || appearance.fontWeight !== '700' ||
          !appearance.fontFamily.startsWith('"Bricolage Grotesque"')) {
        problems.push(`Button variant: ${button.className}`)
      }
    }
    for (const card of root.querySelectorAll('.login-card, .zp-card, .tool-panel, .fp-card, .fe-card, .metier-card, .dash-card, .results-card')) {
      const appearance = getComputedStyle(card)
      if (appearance.borderTopWidth !== '2px' || appearance.borderTopColor !== 'rgb(20, 20, 20)' ||
          appearance.borderRadius !== (innerWidth <= 600 ? '20px' : '24px')) problems.push(`Card variant: ${card.className}`)
    }
    const isPublic = surface === 'public'
    if (root.querySelectorAll('.public-footer').length !== (isPublic ? 1 : 0)) problems.push('Footer context')
    if (root.querySelectorAll('.public-header').length !== (isPublic ? 1 : 0)) problems.push('Header context')
    const footer = root.querySelector('.public-footer')
    if (footer && footer.getBoundingClientRect().top + scrollY < innerHeight - 1) problems.push('Unreserved public content height')
    return problems
  })
  assert.deepEqual(issues, [], `Shared UX on ${page.url()}`)
}
