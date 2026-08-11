// ============================================================
// 猫眼实时票房代理 · Vercel Serverless Function 版
// 放到 Vercel 项目根目录 api/maoyan.js 即可。
// Vercel 国内可访问，Edge 节点访问猫眼相对稳定。
//
// 部署方法：
// 1. 在 GitHub 创建仓库（如 boxoffice-api），上传本文件到 api/maoyan.js
// 2. 登录 vercel.com → New Project → 导入该 GitHub 仓库 → Deploy
// 3. 部署后得到 URL（形如 https://boxoffice-api.vercel.app/api/maoyan）
// 4. 手机页面数据源改用该 URL
//
// 返回数据结构同腾讯云版。
// ============================================================

var https = require("https");
var http = require("http");

var MAOYAN_URL = "https://piaofang.maoyan.com/box-office?ver=normal";
var FALLBACK_URL = "https://cdn.jsdelivr.net/gh/vshg245/presale-tracker@main/maoyan-realtime.json";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function fetchRaw(url, ms) {
  return new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () {
      done = true;
      reject(new Error("超时"));
    }, ms || 8000);
    var mod = url.indexOf("https") === 0 ? https : http;
    var req = mod.get(url, {
      headers: {
        "User-Agent": UA,
        "Referer": "https://piaofang.maoyan.com/",
        "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"
      }
    }, function (resp) {
      var body = "";
      resp.on("data", function (c) { body += c; });
      resp.on("end", function () {
        if (done) return;
        clearTimeout(timer);
        if (resp.statusCode !== 200) { reject(new Error("HTTP " + resp.statusCode)); return; }
        resolve(body);
      });
    });
    req.on("error", function (e) {
      if (done) return;
      clearTimeout(timer);
      reject(e);
    });
  });
}

function parseTopMovies(html) {
  var rowPat = /<tr class="body-row[^"]*">[\s\S]*?<\/tr>/g;
  var rows = html.match(rowPat) || [];
  var movies = [];
  for (var i = 0; i < rows.length && movies.length < 5; i++) {
    var row = rows[i];
    var name = /class="movie-name">([^<]+)<\/p>/.exec(row);
    var box = /class="boxDesc-wrap[^"]*">([^<]+)<\/div>/.exec(row);
    var rate = /class="boxRate-wrap">([^<]+)<\/div>/.exec(row);
    var info = /class="releaseInfo">([^<]*)<\/span>/.exec(row);
    var sumb = /class="sumBox">([^<]*)<\/span>/.exec(row);
    if (!name) continue;
    movies.push({
      rank: movies.length + 1,
      name: name[1].trim(),
      boxOffice: box ? box[1].trim() : "",
      boxRate: rate ? rate[1].trim() : "",
      releaseInfo: info ? info[1].trim() : "",
      sumBox: sumb ? sumb[1].trim() : ""
    });
  }
  return movies;
}

function parseNationalBox(html) {
  var m = /class="boxOffice-num"><span class="num">([\d.]+)<\/span>/.exec(html);
  return m ? m[1] : "";
}

function corsHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Cache-Control": "no-store"
  };
}

module.exports = async function (req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(200, corsHeaders());
    res.end("");
    return;
  }
  try {
    var html = await fetchRaw(MAOYAN_URL, 8000);
    var top = parseTopMovies(html);
    if (!top.length) throw new Error("解析失败");
    res.writeHead(200, corsHeaders());
    res.end(JSON.stringify({
      updated_at: new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }),
      source: "猫眼专业版实时票房",
      source_url: MAOYAN_URL,
      national_box: parseNationalBox(html),
      top: top
    }));
  } catch (err) {
    try {
      var fb = await fetchRaw(FALLBACK_URL, 8000);
      var d = JSON.parse(fb);
      var movies = (d.movies || []).slice(0, 5).map(function (m, i) {
        return {
          rank: i + 1, name: m.movieName || "", boxOffice: m.boxDesc || "",
          boxRate: m.boxRate || "", releaseInfo: m.releaseInfo || "", sumBox: m.sumBoxDesc || ""
        };
      });
      res.writeHead(200, corsHeaders());
      res.end(JSON.stringify({
        updated_at: d.update_time || d.fetch_time || "",
        source: "猫眼专业版实时票房（缓存兜底）",
        source_url: MAOYAN_URL,
        national_box: String(d.national_box_wan || ""),
        top: movies, __fallback: true
      }));
    } catch (e) {
      res.writeHead(502, corsHeaders());
      res.end(JSON.stringify({ error: String(err.message || err) }));
    }
  }
};
