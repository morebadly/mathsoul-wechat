import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Empty } from './ui.jsx';
import { useLanguage } from './i18n.jsx';

export function StudentAdminPage() {
  const { t, feedback } = useLanguage();
  const [students, setStudents] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/admin/students').then((result) => {
      if (active) setStudents(result.students);
    }).catch((failure) => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, []);

  return <section>
    <header className="ph"><h2>{t("学号管理")}</h2></header>
    {error ? <p className="form-error" role="alert">{feedback(error)}</p> : !students ?
      <p className="loading" role="status">{t("正在加载学号…")}</p> : students.length ?
        <div className="tbl top-offset">
          <table aria-label={t("已填写学号的同学")}>
            <thead><tr><th scope="col">{t("姓名")}</th><th scope="col">{t("学号")}</th><th scope="col">{t("年级")}</th><th scope="col">{t("专业")}</th></tr></thead>
            <tbody>{students.map((student) => <tr key={student.userId}>
              <td>{student.name}</td><td className="mono">{student.studentId}</td>
              <td>{student.grade}</td><td>{student.major}</td>
            </tr>)}</tbody>
          </table>
        </div> : <Empty title={t("暂无学号记录")} />}
  </section>;
}
