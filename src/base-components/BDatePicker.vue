<template>
  <DatePicker
    ref="datePicker"
    class="b-date-picker"
    :model-value="innerValue"
    :selection-mode="selectionMode"
    :date-format="dateFormat"
    :hour-format="hourFormat"
    :show-time="showTime"
    :time-only="timeOnly"
    :show-seconds="showSeconds"
    :show-icon="showIcon"
    :min-date="minDate"
    :max-date="maxDate"
    @update:model-value="onUpdateModelValue"
    @input="onInput"
  />
</template>

<script setup lang="ts" generic="T extends Date | (Date | null)[] | null">
import { useEventListener } from '@vueuse/core'
import { isAfter, isBefore, isValid, parse, startOfDay } from 'date-fns'
import _ from 'lodash'
import DatePicker, { type DatePickerProps } from 'primevue/datepicker'
import type { ComponentPublicInstance } from 'vue'

/**
 * PrimeVue DatePicker 의 얇은 래퍼.
 *
 * 1. 프로젝트 기본값 — `date-format="yy-mm-dd"`, `show-icon`. (hourFormat 은 PrimeVue 기본이 '24')
 * 2. v-model 타입 정리 — PrimeVue emit 은 `Date | Date[] | (Date | null)[] | null | undefined` 라
 *    호출부마다 `v as Date | null` 캐스팅이 필요했음. 호출부 v-model 타입(T) 으로 그대로 emit.
 *    - 단일: `Ref<Date | null>` / 범위: `Ref<(Date | null)[] | null>`
 * 3. 수동입력 보정
 *    - 0 패딩 차단 (단일·범위) — PrimeVue 는 키 입력마다 파싱하고, 입력창 값이 formatValue(rawValue) 에
 *      반응형 바인딩돼 있어 '2026-03-1' 만 쳐도 '2026-03-01' 로 덮어써짐 (두 자리 입력 불가).
 *      native input 이벤트를 capture 단계에서 받아, 자리수까지 완성되지 않은 입력은 PrimeVue 로 전달 차단.
 *    - 직접 커밋 (단일만) — show-time 수동입력 시 PrimeVue 가 blur 에 값을 원복하는 버그 우회.
 *      입력이 포맷 자리수와 정확히 일치할 때만 직접 파싱해 커밋.
 * 4. min/max 보정 — PrimeVue 는 범위 선택 수동입력 시 min/max 검사가 누락돼
 *    (isValidSelection 이 every 실패 시에도 true 반환) 범위 밖 날짜가 그대로 커밋됨.
 *    범위 밖이면 model 갱신을 무시하고, 현재 model 의 새 참조를 prop 으로 넘겨 PrimeVue 재동기화
 *    → blur 시 PrimeVue 가 마지막 유효값으로 입력창 원복.
 *
 * 그 외 DatePicker props / 이벤트 (min-date, placeholder, @hide 등) 는 attrs fallthrough.
 * 문자열 ↔ Date 변환은 `useDateModel` 로 호출부에서 처리.
 */
type BDatePickerOwnProps = {
  selectionMode?: 'single' | 'range'
  dateFormat?: string
  hourFormat?: '12' | '24'
  showTime?: boolean
  timeOnly?: boolean
  showSeconds?: boolean
  showIcon?: boolean
  minDate?: Date
  maxDate?: Date
}

type BDatePickerProps = BDatePickerOwnProps &
  /* @vue-ignore */ Omit<DatePickerProps, keyof BDatePickerOwnProps | 'modelValue'>

const props = withDefaults(defineProps<BDatePickerProps>(), {
  selectionMode: 'single',
  dateFormat: 'yy-mm-dd',
  hourFormat: '24',
  showTime: false,
  timeOnly: false,
  showSeconds: false,
  showIcon: true,
})

const model = defineModel<T>()

/**
 * DatePicker 에 넘기는 값 — 평소엔 model 과 동일.
 *
 * PrimeVue updateModel() 은 emit 전에 내부 rawValue 를 먼저 바꾸고, modelValue prop 이 바뀔 때만
 * 내부를 prop 기준으로 재동기화함 (watch modelValue). emit 을 무시하면 prop 이 그대로라
 * 잘못된 값이 내부에 남으므로, 같은 값의 새 참조를 넘겨 watcher 를 다시 태운다.
 */
const innerValue = shallowRef<DatePickerProps['modelValue']>(model.value)
watch(model, (v) => (innerValue.value = v))

/** 현재 model 의 새 참조를 넘겨 PrimeVue 내부 상태를 model 로 되돌림. */
function resyncPicker() {
  const v = model.value
  if (v instanceof Date) innerValue.value = new Date(v)
  else if (Array.isArray(v)) innerValue.value = [...v]
  // null 은 복사가 안 되므로 null ↔ undefined 로 바꿔 변경으로 인식시킴 (PrimeVue 는 둘 다 빈 값 처리)
  else innerValue.value = innerValue.value === null ? undefined : null
}

/** min/max 안인지 — PrimeVue 와 동일하게 날짜 단위로만 비교. */
function isWithinMinMax(d: Date) {
  const day = startOfDay(d)
  if (props.minDate && isBefore(day, startOfDay(props.minDate))) return false
  if (props.maxDate && isAfter(day, startOfDay(props.maxDate))) return false
  return true
}

/** PrimeVue emit 을 호출부 model 타입으로 normalize — undefined 는 null 로. 범위 밖 날짜는 무시. */
function onUpdateModelValue(value: DatePickerProps['modelValue']) {
  if (Array.isArray(value) && value.some((d) => d && !isWithinMinMax(d))) {
    resyncPicker()
    return
  }
  model.value = (value ?? null) as T
}

/** PrimeVue dateFormat 토큰 → date-fns 토큰. 숫자형 토큰만 지원. */
const PV_TO_DATE_FNS: Record<string, string> = {
  yy: 'yyyy',
  y: 'yy',
  mm: 'MM',
  m: 'M',
  dd: 'dd',
  d: 'd',
}

/** date-fns 토큰 → 자리수 정규식. */
const TOKEN_TO_RE: Record<string, string> = {
  yyyy: '\\d{4}',
  yy: '\\d{2}',
  MM: '\\d{2}',
  M: '\\d{1,2}',
  dd: '\\d{2}',
  d: '\\d{1,2}',
  HH: '\\d{2}',
  hh: '\\d{2}',
  mm: '\\d{2}',
  ss: '\\d{2}',
  a: '(?:AM|PM|am|pm)',
}

/**
 * 입력창 텍스트를 해석할 date-fns 포맷 + 자리수 정규식.
 * PrimeVue 표시 형식과 동일 — `<date> <time>`, time 은 `HH:mm[:ss]` / `hh:mm[:ss] a`, 범위는 `<값> - <값>`.
 * dateFormat 에 숫자 외 토큰(월 이름 등)이 있으면 null (보정 안 함).
 *
 * - `re`: 단일 값 1개 (직접 커밋용)
 * - `completeRe`: PrimeVue 로 넘겨도 되는 완성된 입력 — 범위는 시작값만 / 시작값 - 종료값
 */
const cInputRule = computed(() => {
  const timeFmt =
    [props.hourFormat === '12' ? 'hh' : 'HH', 'mm', ...(props.showSeconds ? ['ss'] : [])].join(
      ':',
    ) + (props.hourFormat === '12' ? ' a' : '')

  let fmt: string
  if (props.timeOnly) {
    fmt = timeFmt
  } else {
    const dateFmt = props.dateFormat.replace(/yy|y|mm|m|dd|d/g, (t) => PV_TO_DATE_FNS[t]!)
    if (/[a-zA-Z]/.test(dateFmt.replace(/yyyy|yy|MM|M|dd|d/g, ''))) return null
    fmt = props.showTime ? `${dateFmt} ${timeFmt}` : dateFmt
  }

  const reSrc = fmt
    .split(/(yyyy|yy|MM|M|dd|d|HH|hh|mm|ss|a)/)
    .map((part) => TOKEN_TO_RE[part] ?? _.escapeRegExp(part))
    .join('')

  const completeSrc = props.selectionMode === 'range' ? `${reSrc}(?: - ${reSrc})?` : reSrc

  return { fmt, re: new RegExp(`^${reSrc}$`), completeRe: new RegExp(`^${completeSrc}$`) }
})

const datePickerRef = useTemplateRef<ComponentPublicInstance>('datePicker')

/**
 * 0 패딩 차단 — 자리수까지 완성되지 않은 입력은 PrimeVue onInput 으로 전달하지 않음.
 * 루트에서 capture 로 받으므로 PrimeVue 의 input 리스너(target 단계) 보다 먼저 실행됨.
 * 빈 값(지우기) 은 통과.
 */
function onInputCapture(e: Event) {
  const rule = cInputRule.value
  if (!rule || !(e.target instanceof HTMLInputElement)) return

  const value = e.target.value.trim()
  if (value && !rule.completeRe.test(value)) e.stopPropagation()
}

useEventListener(() => datePickerRef.value?.$el, 'input', onInputCapture, { capture: true })

/** 수동입력 직접 커밋 (단일만) — 포맷과 자리수까지 일치할 때만 직접 파싱해 커밋. */
const onInput = _.debounce((e: Event) => {
  const rule = cInputRule.value
  if (!rule || props.selectionMode !== 'single') return

  const value = (e.target as HTMLInputElement | null)?.value?.trim()
  if (!value || !rule.re.test(value)) return

  const d = parse(value, rule.fmt, new Date())
  if (isValid(d) && isWithinMinMax(d)) model.value = d as T
}, 200)

onBeforeUnmount(() => onInput.cancel())
</script>
