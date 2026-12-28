import type { AssetTextOverrides } from "@handijitcom/domain-asset";

/** What a flat, a room or a pitch refuses: "nesne" is a word no program says. */
const ASSET_WORDS: AssetTextOverrides = {
  objects: {
    parentMissing: "Bağlı olduğu yer bulunamadı; silinmiş olabilir.",
    cycle: "Bir yer kendi içindeki bir yere bağlanamaz.",
    notFound: "Kayıt bulunamadı; silinmiş olabilir.",
    hasChildren: "İçinde başka yerler var; önce onları silin ya da taşıyın.",
  },
};

export { ASSET_WORDS };
