export const bedsCatalog = [
  {
    id: "bed-chester-gold",
    category: "beds",
    title: "سیسەمی چێستەرفیڵدی زێڕین",
    priceNote: "بۆ نرخ پەیوەندی بکە",
    whatsapp: "9647500219191",
    images: [
      "assets/beds/chester-1.jpg"
    ],
    videos: [
      {
        type: "embed", // "embed" بۆ YouTube/Vimeo یان "mp4" بۆ ڤیدیۆی کورت
        url: "https://www.youtube.com/embed/VIDEO_ID",
        poster: "assets/beds/chester-poster.jpg"
      }
    ]
  }
];

export function renderMediaGallery(item) {
  const imgs = (item.images || [])
    .map(src => `<img src="${src}" alt="${item.title}" loading="lazy" />`)
    .join("");

  const vids = (item.videos || [])
    .map(v => {
      if (v.type === "mp4") {
        return `<video controls preload="metadata" poster="${v.poster || ""}" playsinline>
          <source src="${v.url}" type="video/mp4" />
        </video>`;
      }
      return `<div class="video-frame">
        <iframe src="${v.url}" title="${item.title}" loading="lazy" allowfullscreen></iframe>
      </div>`;
    })
    .join("");

  return `<div class="media-gallery">${imgs}${vids}</div>`;
}
