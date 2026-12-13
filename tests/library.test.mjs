import test from 'node:test'
import assert from 'node:assert/strict'
import {account, catalog, decodeFile, FilmIndex, mapped, normalize} from '../web/library.mjs'

test('豆瓣 ID、英文自定义 ID 和含中文查询参数的主页网址',()=>{
  for (const [input,id] of [
    [' 123456789 ', '123456789'],
    ['film_fan-07', 'film_fan-07'],
    ['https://www.douban.com/people/film_fan-07/?from=我的主页','film_fan-07'],
    ['https://movie.douban.com/people/123456789/collect?start=15','123456789'],
    ['http://m.douban.com/people/First-Film','First-Film'],
    ['https://douban.com/people/test/#看过','test']
  ]) assert.equal(account(input),id,input)
})

test('昵称不是 ID，拒绝站外域名、凭据、端口及无效路径',()=>{
  for (const input of ['', '影迷的昵称', 'not an id', 'a'.repeat(49), 'a/path',
    'https://douban.com.invalid/people/123/', 'https://test@www.douban.com/people/test/',
    'https://movie.douban.com:8080/people/test', 'https://movie.douban.com/subject/123/',
    'https://www.douban.com/people/观众/', 'https://www.douban.com/people/',
    'ftp://www.douban.com/people/123/', 'https://[', 'https://www.douban.com/people/u%2Fv'
  ]) assert.equal(account(input),'',input)
})

test('地点匹配优先使用 ID，片名和年份回退只接受唯一结果',()=>{
  const match=catalog(
    [['11','相遇',2000,0,0,'甲','Q1']],
    [['22','相遇',2000,1,2,'乙','Q2','Encounter'],
     ['33','离开',2000,3,4,'丙','Q3','Leave'],
     ['44','离开',2000,5,6,'丁','Q4','Depart'],
     ['55','相遇',2020,7,8,'戊','Q5','Encounter']]
  )
  const exact=match({id:'11',title:'相遇',year:2000})
  assert.equal(exact.method,'id')
  assert.equal(exact.source,'Q1')
  assert.equal(mapped(exact),true)
  const original=match({id:'12',title:'别名',originalTitle:'ＥＮＣＯＵＮＴＥＲ！',year:2020})
  assert.equal(original.method,'title')
  assert.equal(original.location_name,'戊')
  for(const movie of [
    {id:'12',title:'离开',year:2000},
    {id:'12',title:'相遇',originalTitle:'Leave',year:2000},
    {id:'12',title:'相遇'},
    {id:'12',title:'相遇',year:2001}
  ]) assert.equal(match(movie).method,'none')
})

test('分批追加索引后，过滤结果与规范化后的朴素子串搜索完全相同',()=>{
  assert.equal(normalize(' ＡＢＣ · 夜，色！  '),'abc夜色')
  const sample=[
    {id:'a',title:'月夜，花园',originalTitle:'Moonlight',year:1990,location_name:'香 港'},
    {id:'b',title:'AB BA',originalTitle:'a-b',year:2011,location_name:'Kyoto'},
    {id:'c',title:'ＡＡＡＡ',location_name:'京都'},
    {id:'d',title:'Café',location_name:'Paris'},
    {id:'e',title:'🎥 剧场'}
  ]
  const more=Array.from({length:2500},(_,n)=>({
    id:'g'+n,title: n%4 ? '海岸电影 第'+n+'部':'春天的故事'+n,
    year:1980+(n%45), originalTitle:'Film No. '+n,location_name:n%5?'新宿':'Tokyo'
  }))
  const index=new FilmIndex()
  const movies=[]
  for(const chunk of [sample,more]){
    index.add(chunk)
    movies.push(...chunk)
    const slow=movies.map(movie=>({
      id:movie.id,key:normalize([movie.title,movie.originalTitle,movie.year,movie.location_name].filter(Boolean).join(' '))
    }))
    for(const query of ['', '  ， ', '夜', '夜花', '京都', '香港', '🎥', 'Ｃａｆé', 'CAFE\u0301', 'aAa',
      'aba', 'moon LIGHT','MOON，LIGHT', '2020', '新 宿', 'KyotO', '海岸电影第1555', 'Film No.2', '不存在']){
      const q=normalize(query)
      assert.deepEqual(index.find(query).map(m=>m.id),slow.filter(m=>m.key.includes(q)).map(m=>m.id),query)
    }
  }
})

test('导入两种文件结构，只保留展示字段，按影片 ID 去重',()=>{
  const rows=[
    {id:'movie-413',title:'第一版'},
    {id:999,douban_id:'413',title:'第二版',kind:'movie',year:'2001',comment:'短评',rating:5,
     lat:0,lng:-180,location_name:'海上',source:'Q23',cover:'https://img2.doubanio.com/view/photo/m.jpg'},
    {id:'book-11',kind:'book',title:'不应出现'},null,{title:'   '},{title:123}
  ]
  const expected=[{
    id:'413',title:'第二版',originalTitle:'',year:2001,lat:0,lng:-180,location_name:'海上',
    source:'Q23',method:'file',cover_url:'https://img2.doubanio.com/view/photo/m.jpg'
  }]
  assert.deepEqual(decodeFile(rows),expected)
  assert.deepEqual(decodeFile({movies:rows,profile:'不应出现'}),expected)
})

test('文件不能注入外部封面、越界坐标、任意来源链接或内部字段',()=>{
  for(const cover_url of ['javascript:alert(1)','data:image/png;base64,abcd',
    'https://image.tmdb.org.invalid/a.jpg','https://image.tmdb.org@invalid.test/a.jpg',
    'https://example.org/a.png','http://img2.doubanio.com/view/a.jpg']){
    const [movie]=decodeFile([{title:'片名',id:'../bad',lat:91,lng:0,year:'未知',
      cover_url,source:'https://invalid.test/',method:'id',searchKey:'污染',review:'短评'}])
    assert.equal(movie.cover_url,'')
    assert.equal(movie.year,null)
    assert.equal(mapped(movie),false)
    assert.match(movie.id,/^local-\d+$/)
    for(const key of ['method','source','review','searchKey'])assert.equal(Object.hasOwn(movie,key),false)
  }
  for(const [lat,lng] of [[NaN,7],[8,Infinity],[0,-181],['0',0],[null,0]]){
    assert.equal(mapped(decodeFile([{title:'片名',lat,lng}])[0]),false)
  }
  const [valid]=decodeFile([{title:'长'.repeat(1000),lat:90,lng:180,source:'bad',cover_url:'https://image.tmdb.org/t/p/w92/x.jpg'}])
  assert.ok(valid.title.length<=300)
  assert.equal(valid.source,undefined)
  assert.ok(valid.cover_url.startsWith('https://image.tmdb.org/'))
})

test('无效、空白和过大的导入文件给出用户可读的错误',()=>{
  for(const raw of [null,{},'text',{movies:{}},[],[null,false],Array(30001).fill({title:'电影'})]){
    assert.throws(()=>decodeFile(raw),/文件|影片/)
  }
})
