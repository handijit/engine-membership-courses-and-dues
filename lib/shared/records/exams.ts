import { defineRecord } from "@handijitcom/engine-kit";

/**
 * Deneme (`exams.exam`): a mock exam with its sections, its net rule and its answer keys. What each
 * question asks is said on its own page (`exams.questions`).
 */
const EXAM = defineRecord({
  id: "exam",
  module: "exams",
  class: "main",
  channel: "exams.exam",
  terms: { one: "exam", many: "exam.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Ad",
      required: true,
      search: true,
      maxLength: 200,
    },
    exam_type: {
      kind: "text",
      label: "Sınav türü",
      required: true,
      maxLength: 40,
      help: "Örneğin TYT ya da LGS. Netler aynı türün denemeleriyle karşılaştırılır.",
    },
    publisher: {
      kind: "text",
      label: "Yayın",
      search: true,
      maxLength: 200,
      help: "Sonuç dosyasının sütunları yayına göre hatırlanır.",
    },
    held_on: { kind: "date", label: "Tarih", required: true },
    wrong_per_right: {
      kind: "integer",
      label: "Kaç yanlış bir doğruyu götürür",
      required: true,
      default: 4,
      min: 0,
      max: 10,
      help: "TYT ve AYT'de 4, LGS'de 3. Götürmüyorsa 0 yazın.",
    },
    choice_count: {
      kind: "integer",
      label: "Seçenek sayısı",
      required: true,
      default: 5,
      min: 2,
      max: 5,
    },
    sections: {
      kind: "rows",
      label: "Bölümler",
      required: true,
      maxRows: 20,
      columns: {
        label: { kind: "text", label: "Ders", required: true, maxLength: 100 },
        question_count: {
          kind: "integer",
          label: "Soru sayısı",
          required: true,
          min: 1,
          max: 400,
        },
      },
    },
    booklets: {
      kind: "rows",
      label: "Cevap anahtarı",
      maxRows: 8,
      help: "Dosyada doğru ve yanlış sayıları varsa boş bırakın. İptal edilen soruya * yazın.",
      columns: {
        code: { kind: "text", label: "Kitapçık", required: true, maxLength: 8 },
        key: {
          kind: "text",
          label: "Cevaplar (ABCDE…)",
          required: true,
          maxLength: 600,
        },
        order: {
          kind: "text",
          label: "İlk kitapçıkta kaçıncı soru",
          maxLength: 2000,
        },
      },
    },
    question_count: { kind: "integer", label: "Soru", readOnly: true },
    is_current: { kind: "boolean", label: "Bu dönem", readOnly: true },
    result_count: { kind: "integer", label: "Giren", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "exam_type", sortable: false },
      { field: "publisher", sortable: false },
      { field: "held_on" },
      { field: "question_count", sortable: false },
      { field: "result_count", sortable: false },
    ],
    defaultSort: { field: "held_on", direction: "desc" },
    filters: [
      {
        id: "current",
        label: "Bu dönem",
        field: "is_current",
        kind: "boolean",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export { EXAM };
