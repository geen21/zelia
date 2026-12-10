import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { usersAPI } from '../lib/api'
import { TOOLBOX_ITEMS, TOOLBOX_CATEGORIES, TOOLBOX_CATEGORY_DETAILS } from '../lib/levelMapping'
import { fetchProgression } from '../lib/progression'
import { PiArrowUpRight, PiCheckCircle, PiToolbox } from 'react-icons/pi'
import { ToolIcon } from '../components/ToolExperience'
import './BoiteAOutils.css'

function normalizeExtraInfoEntries(response) {
  if (Array.isArray(response?.data?.entries)) return response.data.entries
  if (Array.isArray(response?.data)) return response.data
  return []
}

function slugifyCategory(category) {
  return String(category || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function getToolQuestIds(tool) {
  return [
    tool.id ? `tool:${tool.id}` : '',
    Number.isFinite(tool.componentLevel) ? `level_${tool.componentLevel}` : '',
    ...(tool.legacyLevels || []).map((level) => `level_${level}`)
  ].filter(Boolean)
}

function isToolCompleted(tool, completedQuestIds, completedExtraIds) {
  if (getToolQuestIds(tool).some((questId) => completedQuestIds.has(questId))) return true

  const levelPrefixes = (tool.legacyLevels || [])
    .map((level) => `niveau${level}`.toLowerCase())

  for (const entryId of completedExtraIds) {
    if (levelPrefixes.some((prefix) => entryId.startsWith(prefix))) return true
  }

  return false
}

export default function BoiteAOutils() {
  const [completedQuestIds, setCompletedQuestIds] = useState(() => new Set())
  const [completedExtraIds, setCompletedExtraIds] = useState(() => new Set())

  useEffect(() => {
    let active = true
    ;(async () => {
      const [progression, extraInfoResponse] = await Promise.all([
        fetchProgression(),
        usersAPI.getExtraInfo().catch(() => null)
      ])

      if (!active) return
      setCompletedQuestIds(new Set((progression?.quests || []).map((questId) => String(questId).toLowerCase())))
      setCompletedExtraIds(new Set(normalizeExtraInfoEntries(extraInfoResponse).map((entry) => String(entry?.question_id || '').toLowerCase()).filter(Boolean)))
    })()

    return () => { active = false }
  }, [])

  const groupedTools = useMemo(() => (
    TOOLBOX_CATEGORIES
      .map((category) => ({
        category,
        slug: slugifyCategory(category),
        description: TOOLBOX_CATEGORY_DETAILS[category] || '',
        tools: TOOLBOX_ITEMS.filter((tool) => tool.category === category)
      }))
      .filter((group) => group.tools.length > 0)
  ), [])

  return (
    <div className="outils-page ui-enter">
      <section className="tool-header outils-header">
        <span className="tool-header-icon"><PiToolbox size={30} aria-hidden="true" /></span>
        <div className="outils-header-copy">
          <p className="tool-eyebrow">À ton rythme</p>
          <h1>Boîte à outils</h1>
          <p className="tool-description">Un quiz, une idée à explorer ou une candidature à préparer ? Choisis ce qui te sera utile aujourd'hui.</p>
        </div>
      </section>

      <nav className="outils-categories" aria-label="Objectifs des outils">
        {groupedTools.map((group) => (
          <a
            key={group.slug}
            href={`#outils-${group.slug}`}
            className="outils-category"
          >
            {group.category}
          </a>
        ))}
      </nav>

      <div className="outils-groups">
        {groupedTools.map((group) => (
          <section key={group.slug} id={`outils-${group.slug}`} className="outils-group" aria-labelledby={`heading-${group.slug}`}>
            <div className="outils-group-head">
              <h2 id={`heading-${group.slug}`}>{group.category}</h2>
              {group.description && <p>{group.description}</p>}
            </div>
            <div className="outils-grid">
              {group.tools.map((tool) => {
                const completed = isToolCompleted(tool, completedQuestIds, completedExtraIds)
                return (
                  <Link
                    key={tool.id || tool.path}
                    to={tool.path}
                    className={`outils-tile${completed ? ' is-completed' : ''}`}
                  >
                    <div className="outils-tile-top">
                      <span className="outils-tile-icon"><ToolIcon name={tool.icon} size={26} /></span>
                      {completed && <span className="outils-completed"><PiCheckCircle aria-hidden="true" />Déjà exploré</span>}
                    </div>
                    <h3>{tool.title}</h3>
                    <p>{tool.description}</p>
                    <span className="outils-tile-action">{completed ? 'Reprendre' : 'Découvrir'}<PiArrowUpRight aria-hidden="true" /></span>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
