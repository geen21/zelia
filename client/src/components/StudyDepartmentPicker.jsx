import React, { useId, useMemo, useRef, useState } from 'react'
import { PiCheck, PiMagnifyingGlass, PiX } from 'react-icons/pi'
import { normalizeRelevanceText } from '../lib/formationRelevance.js'
import { STUDY_DEPARTMENT_ITEMS } from '../lib/studyDepartmentOptions.js'

const SEARCHABLE_DEPARTMENTS = STUDY_DEPARTMENT_ITEMS.map((item, order) => ({
  ...item,
  order,
  normalizedCode: normalizeRelevanceText(item.code),
  normalizedName: normalizeRelevanceText(item.name),
  normalizedCities: normalizeRelevanceText(item.referenceCities),
  searchableText: normalizeRelevanceText(`${item.code} ${item.name} ${item.referenceCities}`)
}))

const DEPARTMENT_BY_CODE = new Map(SEARCHABLE_DEPARTMENTS.map((item) => [item.code, item]))

function filterDepartments(query) {
  const normalized = normalizeRelevanceText(query)
  if (!normalized) return SEARCHABLE_DEPARTMENTS

  const tokens = normalized.split(' ').filter(Boolean)
  const matches = SEARCHABLE_DEPARTMENTS.filter((item) =>
    tokens.every((token) => item.searchableText.includes(token))
  )

  return matches.sort((a, b) => {
    const score = (item) => {
      if (item.normalizedCode === normalized) return 0
      if (item.normalizedCode.startsWith(normalized)) return 1
      if (item.normalizedName.startsWith(normalized)) return 2
      if (item.normalizedCities.startsWith(normalized)) return 3
      return 4
    }
    return score(a) - score(b) || a.order - b.order
  })
}

export default function StudyDepartmentPicker({ selectedCodes = [], onChange }) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const baseId = useId()
  const searchId = `${baseId}-search`
  const listboxId = `${baseId}-listbox`
  const hintId = 'orientation-study-department-hint'
  const searchInputRef = useRef(null)
  const optionRefs = useRef(new Map())

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes])

  const selectedItems = useMemo(
    () => selectedCodes
      .map((code) => DEPARTMENT_BY_CODE.get(code))
      .filter(Boolean)
      .sort((a, b) => a.order - b.order),
    [selectedCodes]
  )

  const filteredDepartments = useMemo(() => filterDepartments(query), [query])

  const toggleDepartment = (code) => {
    const nextSet = new Set(selectedCodes)
    if (nextSet.has(code)) nextSet.delete(code)
    else nextSet.add(code)
    const nextCodes = SEARCHABLE_DEPARTMENTS
      .filter((item) => nextSet.has(item.code))
      .map((item) => item.code)
    onChange(nextCodes)
  }

  const removeDepartment = (code, focusFallback = false) => {
    const nextCodes = selectedItems
      .filter((item) => item.code !== code)
      .map((item) => item.code)
    onChange(nextCodes)
    if (focusFallback && nextCodes.length === 0) {
      searchInputRef.current?.focus()
    }
  }

  const clearSearch = () => {
    setQuery('')
    setActiveIndex(-1)
    searchInputRef.current?.focus()
  }

  const scrollOptionIntoView = (index) => {
    const item = filteredDepartments[index]
    if (!item) return
    optionRefs.current.get(item.code)?.scrollIntoView({ block: 'nearest' })
  }

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      event.stopPropagation()
      clearSearch()
      return
    }
    if (!filteredDepartments.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = activeIndex < filteredDepartments.length - 1 ? activeIndex + 1 : 0
      setActiveIndex(next)
      scrollOptionIntoView(next)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = activeIndex > 0 ? activeIndex - 1 : filteredDepartments.length - 1
      setActiveIndex(next)
      scrollOptionIntoView(next)
    } else if (event.key === 'Enter') {
      const targetIndex = activeIndex >= 0 ? activeIndex : (filteredDepartments.length === 1 ? 0 : -1)
      if (targetIndex >= 0 && filteredDepartments[targetIndex]) {
        event.preventDefault()
        toggleDepartment(filteredDepartments[targetIndex].code)
      }
    }
  }

  const handleOptionKeyDown = (event, index) => {
    if (!filteredDepartments.length) return
    let next = -1
    if (event.key === 'ArrowDown') next = (index + 1) % filteredDepartments.length
    else if (event.key === 'ArrowUp') next = (index - 1 + filteredDepartments.length) % filteredDepartments.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = filteredDepartments.length - 1
    if (next < 0) return
    event.preventDefault()
    setActiveIndex(next)
    const nextItem = filteredDepartments[next]
    if (nextItem) optionRefs.current.get(nextItem.code)?.focus()
  }

  const activeOptionId = activeIndex >= 0 && filteredDepartments[activeIndex]
    ? `${listboxId}-${filteredDepartments[activeIndex].code}`
    : undefined

  return (
    <div className="orientation-department-field">
      <div className="orientation-department-head">
        <label htmlFor={searchId}>Départements d’études</label>
        <span className={`orientation-department-count${selectedItems.length ? ' is-active' : ''}`} aria-live="polite">
          {selectedItems.length === 0
            ? 'Choisis au moins 1'
            : selectedItems.length === 1
              ? '1 sélectionné'
              : `${selectedItems.length} sélectionnés`}
        </span>
      </div>

      {selectedItems.length > 0 && (
        <div className="orientation-department-chips" role="list" aria-label="Départements sélectionnés">
          {selectedItems.map((item) => (
            <div key={item.code} role="listitem" className="orientation-department-chip-item">
              <button
                type="button"
                className="orientation-department-chip"
                onClick={(event) => removeDepartment(item.code, event.detail === 0)}
                aria-label={`Retirer ${item.code} — ${item.name}`}
              >
                <span className="orientation-department-chip-code">{item.code}</span>
                <span className="orientation-department-chip-name">{item.name}</span>
                <PiX size={14} aria-hidden="true" focusable="false" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="orientation-department-picker">
        <div className="orientation-department-search">
          <PiMagnifyingGlass className="orientation-department-search-icon" size={18} aria-hidden="true" focusable="false" />
          <input
            ref={searchInputRef}
            id={searchId}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(-1)
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Rechercher (ex : 75, Lyon)…"
            autoComplete="off"
            aria-controls={listboxId}
            aria-describedby={hintId}
            aria-activedescendant={activeOptionId}
          />
          {query && (
            <button
              type="button"
              className="orientation-department-search-clear"
              onClick={clearSearch}
              aria-label="Effacer la recherche"
            >
              <PiX size={16} aria-hidden="true" focusable="false" />
            </button>
          )}
        </div>

        <div
          id={listboxId}
          className="orientation-department-list"
          role="listbox"
          aria-multiselectable="true"
          aria-label="Liste des départements d’études"
        >
          {filteredDepartments.length > 0 ? (
            filteredDepartments.map((item, index) => {
              const isSelected = selectedSet.has(item.code)
              const isHighlighted = index === activeIndex
              return (
                <button
                  key={item.code}
                  ref={(node) => {
                    if (node) optionRefs.current.set(item.code, node)
                    else optionRefs.current.delete(item.code)
                  }}
                  id={`${listboxId}-${item.code}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`orientation-department-option${isSelected ? ' is-selected' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
                  onClick={() => {
                    setActiveIndex(index)
                    toggleDepartment(item.code)
                  }}
                  onKeyDown={(event) => handleOptionKeyDown(event, index)}
                >
                  <span className="orientation-department-option-code">{item.code}</span>
                  <span className="orientation-department-option-copy">
                    <span className="orientation-department-option-name">{item.name}</span>
                    {item.cities && <span className="orientation-department-option-cities">{item.cities}</span>}
                  </span>
                  <span className="orientation-department-option-check" aria-hidden="true">
                    {isSelected && <PiCheck size={14} />}
                  </span>
                </button>
              )
            })
          ) : (
            <div className="orientation-department-empty" role="status">
              <p>Aucun département trouvé pour « {query.trim()} ».</p>
              <button
                type="button"
                className="orientation-department-empty-reset"
                onClick={clearSearch}
              >
                Afficher tous les départements
              </button>
            </div>
          )}
        </div>
      </div>

      <small id={hintId}>Tu peux sélectionner plusieurs départements. Je cherche dans tous ces départements, pas seulement dans les villes indiquées.</small>
    </div>
  )
}
