export const schoolFeed = 'https://www.jwc.uestc.edu.cn/tzgg/xsswgg.htm'
export const computing = {
  教务科: 'https://www.scse.uestc.edu.cn/tzgg/jwk.htm',
  学生科: 'https://www.scse.uestc.edu.cn/tzgg/xsk.htm',
}
export const computingLists = Object.values(computing)
export const presets = { 教务处: schoolFeed, ...computing }
