import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Paper from "@mui/material/Paper";

interface TableProps {
  data: { [key: string]: (string | number)[] };
}

export default function TableComponent({ data }: TableProps) {
  const columns = Object.keys(data); // Extract column names from the object keys
  const rowCount = Math.max(...Object.values(data).map((arr) => arr.length)); // Find the maximum row length

  return (
    <Paper style={{ height: 400, width: "100%" }}>
      <TableContainer>
        <Table>
          <TableHead>
            <TableRow>
              {columns.map((col) => (
                <TableCell key={col}>{col}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {Array.from({ length: rowCount }).map((_, rowIndex) => (
              <TableRow key={rowIndex}>
                {columns.map((col) => (
                  <TableCell key={col + rowIndex}>
                    {data[col][rowIndex] !== undefined
                      ? data[col][rowIndex]
                      : ""}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}
